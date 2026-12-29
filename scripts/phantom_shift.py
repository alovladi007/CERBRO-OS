"""Independent head-phantom transfer analysis and digital fault controls. Reads local, pinned data only."""
import argparse
from dataclasses import dataclass
from hashlib import sha256
from io import BytesIO
from itertools import combinations
import json
from math import fsum
import os
from pathlib import Path
import platform
import re
from zipfile import ZipFile

for key in ("OMP_NUM_THREADS","MKL_NUM_THREADS","NUMEXPR_NUM_THREADS","OPENBLAS_NUM_THREADS"):
    os.environ[key] = "1"

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
PUBLISHED = "be942e320ca44607834281fcbcc9f1c399e053e4"
PLAN = "2b8773e01e32155a4ad6a7264d9c8f9416d8764cbe60c38929f4b6834cf0bea7"
ARCHIVE = "45f28b897fafb1c7e6733b582eafa2ee35f5793eca251ee555786a60d1c55dbe"
MEMBERS = {
    "Brain.npz":"528dc8970907967d7f423f5f9c220deb9d98224040f574fd07e03a1412205c56",
    "Eyes.npz":"fb6dca008e33625ddc39409443aa6bb9000992762527c8e7b4ddc416d79aec74",
    "Walking.npz":"b46971b01a220b3a539a8a07cb77275a06031aea85e6bf6efda38b0c9d0e7b1a",
    "report.json":"3425062a00945d05bf3a70e1e8fbc3365e8adfd7cc5f5c87cc0297abdd37f9d0",
    "sources.json":"d517339c2e5d6b56b67e89127a7fc062cef6f86bafe7c71ac935760770d5e095",
    "dataset_description.json":"9c1f40baa868ac7d283e26d2e5d3a5034b076da0d50751094e61a48646828358",
    "source-waveforms-readme.txt":"629fd6ffe57851aeeff55832004a64e61241eb36611eaaef99d00bfb9cc3183a",
}
HZ, LENGTH, WINDOW, LAG = 512, 15360, 2560, 16
CHANNELS = ["A1","A2","A3","A4"]
STARTS = tuple(range(WINDOW,LENGTH,WINDOW))
SWAPS = [("swap",pair) for pair in combinations(range(4),2)]
DYNAMIC = SWAPS + [(name,(j,)) for name in ("delay","gain","flat") for j in range(4)]
FAULTS = DYNAMIC + [("step",(j,)) for j in range(4)]
ARRAYS = {
    "source":((LENGTH,21),"<f8"), "measured_uV":((LENGTH,4),"<f4"),
    "time_s":((LENGTH,),"<f8"), "marker_sample":((),"<i8"),
}


def check(ok,message):
    if not ok:
        raise ValueError(message)


def close(a,b,tolerance=1e-6):
    check(np.shape(a)==np.shape(b) and np.allclose(a,b,atol=tolerance,rtol=0),"Numeric replay disagreement")


def read_kit(path):
    check(path.is_file() and not path.is_symlink() and not path.resolve().is_relative_to(ROOT)
          and path.stat().st_size==6698203, "Use the original public kit outside the source tree")
    raw = path.read_bytes()
    check(sha256(raw).hexdigest()==ARCHIVE,"Replay archive digest mismatch")
    with ZipFile(BytesIO(raw)) as z:
        check(len(z.namelist())==len(set(z.namelist())) and MEMBERS.keys()<=set(z.namelist()),
              "Incomplete or ambiguous replay archive")
        payloads = {}
        for name,digest in MEMBERS.items():
            check(0<z.getinfo(name).file_size<3_000_000,"Invalid kit member size")
            contents = z.read(name)
            check(sha256(contents).hexdigest()==digest, "Replay member digest mismatch")
            payloads[name] = contents
    metadata = json.loads(payloads["dataset_description.json"])
    check(metadata["License"]=="CC0" and metadata["DatasetDOI"]=="doi:10.18112/openneuro.ds004784.v1.0.4",
          "Dataset provenance mismatch")
    published = json.loads(payloads["report.json"])
    js = (ROOT/"web/lib/phantom-replay.mjs").read_text()
    fixture = json.loads(js.split("export const reference = ",1)[1].split(";",1)[0])
    check(published==fixture and ("export const walkingHash = '"+MEMBERS["Walking.npz"]+"'") in js,
          "Existing browser replay differs from the kit")
    return payloads,published


def decode(raw):
    with ZipFile(BytesIO(raw)) as z:
        check(sorted(z.namelist())==sorted(k+".npy" for k in ARRAYS)
              and all(0<i.file_size<3_000_000 for i in z.infolist()), "Unexpected array inventory")
    with np.load(BytesIO(raw),allow_pickle=False,max_header_size=1024) as z:
        data = {}
        for key,(shape,dtype) in ARRAYS.items():
            arr = z[key]
            check(arr.shape==shape and arr.dtype.str==dtype and arr.flags.c_contiguous and np.isfinite(arr).all(),
                  "Unexpected array format")
            data[key] = arr
    check(np.array_equal(data["time_s"],np.arange(LENGTH)/HZ) and data["marker_sample"].item()>=0,
          "Invalid sampling grid or marker")
    return data["source"],data["measured_uV"].astype(np.float64)


def predict(source,weights):
    return weights[0] + source[:,:10] @ weights[1:]


def prefix(error):
    return error[:WINDOW].mean(axis=0)


def centered(block):
    return block-block.mean(axis=0)


def percentile(error):
    return np.quantile(np.abs(error),.99,axis=0,method="linear")


def candidate_scores(predicted,observed,start):
    """Return improvements over identity in squared microvolts, without a scenario label."""
    stop = start+WINDOW
    region = slice(start+LAG,stop)
    measured = centered(observed[region])
    x = centered(predicted[region])
    lagged = centered(predicted[start:stop-LAG])
    baseline = ((measured-x)**2).mean(axis=0)
    errors = {k:((measured-alt)**2).mean(axis=0) for k,alt in
              (("delay",lagged),("gain",1.5*x),("flat",0.))}
    values = []
    for kind,cols in DYNAMIC:
        if kind=="swap":
            i,j = cols
            after = ((measured[:,i]-x[:,j])**2).mean()+((measured[:,j]-x[:,i])**2).mean()
            values.append((baseline[i]+baseline[j]-after)/2)
        else:
            j = cols[0]
            values.append(baseline[j]-errors[kind][j])
    return np.asarray(values)


def scalar_score(predicted,observed,start,kind,cols):
    """Independent check using each channel's centered residual, with scalar sums."""
    per_channel = []
    for i in cols:
        delta = []
        original = []
        for t in range(start+LAG,start+WINDOW):
            y = float(observed[t,i])
            x = float(predicted[t,i])
            original.append(y-x)
            if kind=="swap":
                template = float(predicted[t,cols[1] if i==cols[0] else cols[0]])
            elif kind=="delay":
                template = float(predicted[t-LAG,i])
            elif kind=="gain":
                template = 1.5*x
            else:
                template = 0.
            delta.append(y-template)
        def variance(values):
            mean = fsum(values)/len(values)
            return fsum((v-mean)**2 for v in values)/len(values)
        per_channel.append(variance(original)-variance(delta))
    return fsum(per_channel)/len(per_channel)


def dc_scores(error):
    adjusted = error-prefix(error)
    return np.array([np.abs(adjusted[t+LAG:t+WINDOW].mean(axis=0)) for t in STARTS])


@dataclass(frozen=True)
class Model:
    weights: np.ndarray
    legacy: np.ndarray
    raw: np.ndarray
    adjusted: np.ndarray
    dc: np.ndarray
    shape: float

    def __post_init__(self):
        for arr in (self.weights,self.legacy,self.raw,self.adjusted,self.dc):
            check(np.isfinite(arr).all(),"Non-finite fit or tuning limits")
            arr.flags.writeable=False
        check(np.isfinite(self.shape) and self.shape>=0,"Invalid template limit")


def fit(brain,eyes):
    source,signals = brain
    check(np.array_equal(source,eyes[0]),"Programmed source differs on Eyes")
    x = np.column_stack((np.ones(LENGTH),source[:,:10]))
    weights,_,rank,_ = np.linalg.lstsq(x,signals,rcond=None)
    check(rank==11,"Brain design is rank deficient")
    q,r = np.linalg.qr(x)
    close(weights,np.linalg.solve(r,q.T @ signals))
    predicted = predict(source,weights)
    error = eyes[1]-predicted
    scores = np.array([candidate_scores(predicted,eyes[1],t) for t in STARTS])
    return Model(weights,percentile(error),percentile(error[WINDOW:]),percentile(error[WINDOW:]-prefix(error)),
                 dc_scores(error).max(axis=0),max(0.,float(scores.max())))


def verify_original(model,published,prediction,walking):
    frozen = published["frozen_model"]
    close(model.weights,frozen["weights"])
    close(model.legacy,frozen["limits_uV"])
    absolute = np.abs(walking-prediction)
    close(absolute.max(axis=0),published["peak_absolute_residual_uV"])
    check(published["samples"]==LENGTH and published["channels"]==CHANNELS
          and published["qualification_condition"]=="Walking" and frozen["training"]=="Brain"
          and frozen["threshold_selection"]=="Eyes"
          and (absolute>model.legacy).sum(axis=0).tolist()==published["samples_over_limit"],
          "Original replay failed")


def error_summary(error,limits):
    z = error[WINDOW:]
    over = np.abs(z)>limits
    blocks = z.reshape(len(STARTS),WINDOW,4)
    return dict(rmseUv=float(np.sqrt(np.mean(z**2))),channelRmseUv=np.sqrt((z**2).mean(axis=0)).tolist(),
                excess=int(over.sum()),channelExcess=over.sum(axis=0).tolist(),
                windowRmseUv=np.sqrt((blocks**2).mean(axis=(1,2))).tolist(),
                windowExcess=over.reshape(blocks.shape).sum(axis=(1,2)).tolist())


def transfer(prediction,measurement,model):
    error = measurement-prediction
    bias = prefix(error)
    return dict(startupOffsetUv=bias.tolist(),raw=error_summary(error,model.raw),
                adjusted=error_summary(error-bias,model.adjusted))


def inject(original,kind,cols):
    check((kind,cols) in FAULTS or (kind in ("constant","sham") and cols in [(i,) for i in range(4)]),
          "Unknown digital fault")
    out = original.copy()
    start,stop = 2*WINDOW,5*WINDOW
    region = slice(start,stop)
    base = prefix(original)
    i = cols[0]
    if kind=="swap":
        j = cols[1]
        out[region,i] = base[i]+(original[region,j]-base[j])
        out[region,j] = base[j]+(original[region,i]-base[i])
    elif kind=="delay":
        out[region,i] = original[start-LAG:stop-LAG,i]
    elif kind=="gain":
        out[region,i] = base[i]+1.5*(original[region,i]-base[i])
    elif kind=="flat":
        out[region,i] = base[i]
    elif kind=="step":
        out[region,i] += 100.
    elif kind=="constant":
        out[:,i] += 100.
    else:
        out[region,i] += 0.
    return out


def diagnose(prediction,signals,model):
    masks = dc_scores(signals-prediction)>model.dc
    output = []
    for start,mask in zip(STARTS,masks):
        scores = candidate_scores(prediction,signals,start)
        i = int(scores.argmax())
        kind,cols = DYNAMIC[i] if scores[i]>model.shape else ("none",())
        output.append((kind,cols,tuple(np.flatnonzero(mask).tolist())))
    return output


def flags(items):
    return dict(windows=len(items),shape=sum(kind!="none" for kind,_,_ in items),
                dc=sum(bool(offset) for _,_,offset in items),
                both=sum(kind!="none" and bool(offset) for kind,_,offset in items))


def verdict(expected,observed):
    kind,cols = expected
    predicted,locations,offset = observed
    if kind=="step":
        if not offset:
            return "missed"
        return "exact" if offset==cols else "wrongChannels"
    if predicted=="none":
        return "missed"
    if predicted!=kind:
        return "wrongClass"
    return "exact" if locations==cols else "wrongChannels"


def stress(prediction,walking,model):
    control = diagnose(prediction,walking,model)
    sham = inject(walking,"sham",(0,))
    check(np.array_equal(sham,walking) and diagnose(prediction,sham,model)==control,"Sham control failed")
    raw = walking-prediction
    residual = raw-prefix(raw)
    for i in range(4):
        biased = inject(walking,"constant",(i,))
        error = biased-prediction
        close(residual,error-prefix(error),1e-8)
        check(diagnose(prediction,biased,model)==control,"Persistent offset control failed")
    rows = {}
    for kind,cols in FAULTS:
        modified = inject(walking,kind,cols)
        observed = diagnose(prediction,modified,model)
        check(observed[0]==control[0] and observed[-1]==control[-1],"Inactive window changed")
        if kind!="step":
            # Cross-check the known candidate on an active window. The scorer never receives that label.
            index = DYNAMIC.index((kind,cols))
            reference = scalar_score(prediction,modified,2*WINDOW,kind,cols)
            close(candidate_scores(prediction,modified,2*WINDOW)[index],reference)
        family = rows.setdefault(kind,dict(scenarios=0,exact=0,missed=0,wrongChannels=0,wrongClass=0,
                                             exactOnControl=0,newExact=0,windows=0,shape=0,dc=0,both=0))
        family["scenarios"]+=1
        for key,value in flags(observed[1:4]).items():
            family[key]+=value
        for old,new in zip(control[1:4],observed[1:4]):
            before = verdict((kind,cols),old)
            now = verdict((kind,cols),new)
            family[now]+=1
            family["exactOnControl"]+=int(before=="exact")
            family["newExact"]+=int(now=="exact" and before!="exact")
    windows = [dict(startSeconds=t//HZ,shape=k,channels=[CHANNELS[i] for i in cols],
                    dc=[CHANNELS[i] for i in offset]) for t,(k,cols,offset) in zip(STARTS,control)]
    return dict(unmodified=dict(flags(control),byWindow=windows),families=rows,scenarios=len(FAULTS),
                alteredWindows=3*len(FAULTS),unchangedOutsideWindows=2*len(FAULTS),
                unchangedShamWindows=5,unchangedPersistentBiasWindows=20)


def study(path):
    check(re.fullmatch("[0-9a-f]{40}",PUBLISHED) and
          sha256((ROOT/"docs/PHANTOM-SHIFT-PLAN.md").read_bytes()).hexdigest()==PLAN,"Protocol not frozen")
    kit,published = read_kit(path)
    brain,eyes = (decode(kit[name+".npz"]) for name in ("Brain","Eyes"))
    model = fit(brain,eyes)
    walking = decode(kit["Walking.npz"])
    check(np.array_equal(brain[0],walking[0]),"Programmed source differs on Walking")
    prediction = predict(brain[0],model.weights)
    verify_original(model,published,prediction,walking[1])
    for start in STARTS:
        scores = candidate_scores(prediction,walking[1],start)
        for i,(kind,cols) in enumerate(DYNAMIC):
            close(scores[i],scalar_score(prediction,walking[1],start,kind,cols))
    conditions = {label:transfer(prediction,data[1],model)
                  for label,data in [("Brain",brain),("Eyes",eyes),("Walking",walking)]}
    results = stress(prediction,walking[1],model)
    return dict(schema="cerebro-phantom-shift-v1",dataset="OpenNeuro ds004784 v1.0.4",license="CC0",
                credit="Downey RJ and Ferris DP. Sensors 2023, 23, 8214. doi:10.3390/s23198214",
                protocolCommit=PUBLISHED,protocolSha256=PLAN,scriptSha256=sha256(Path(__file__).read_bytes()).hexdigest(),
                archiveSha256=ARCHIVE,memberSha256=MEMBERS,software=dict(python=platform.python_version(),numpy=np.__version__),
                original=dict(reproduced=True,revision=published["revision"],excess=published["samples_over_limit"],
                              limitsUv=published["frozen_model"]["limits_uV"],peakUv=published["peak_absolute_residual_uV"]),
                channels=CHANNELS,sampleRateHz=HZ,framesPerCondition=LENGTH,measuredSamples=3*LENGTH*4,
                prefixFrames=WINDOW,comparisonSamplesPerCondition=(LENGTH-WINDOW)*4,
                diagnosticFramesPerWindow=WINDOW-LAG,
                limits=dict(rawUv=model.raw.tolist(),adjustedUv=model.adjusted.tolist(),
                            shapeUvSquared=model.shape,dcUv=model.dc.tolist()),
                transfer=conditions,stress=results,
                scope="Same programmed waveform and previously studied Walking segment. Digital perturbations only. "
                      "No device identity or hardware failure established.")


if __name__=="__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("kit",type=Path)
    parsed = parser.parse_args()
    print(json.dumps(study(parsed.kit),sort_keys=True,indent=2,allow_nan=False))
