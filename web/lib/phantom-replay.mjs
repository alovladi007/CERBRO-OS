// Fixed reference fixture from OpenNeuro ds004784 v1.0.4 (Downey & Ferris, CC0).
export const reference = {
  "revision": "47cf1f4c477ec183a600961ecee5660072a009c13940c64a58b61de4bdf5c8b6",
  "frozen_model": {
    "model": "instantaneous linear mixture of 10 brain sources plus intercept",
    "weights": [
      [
        -8100.581710422379,
        -1920.1971037670671,
        415.1830064818105,
        -19024.87371280945
      ],
      [
        6.760559905862786,
        4.419832150770375,
        2.202741899741809,
        -0.4536478351245853
      ],
      [
        0.3129205672634002,
        -0.11776140332800036,
        -0.5404057698493878,
        -1.0016713609230223
      ],
      [
        2.324500837379916,
        1.843193577905499,
        1.399949763117607,
        0.44178380494034714
      ],
      [
        0.9733283926450732,
        0.8398692557737168,
        0.7223183789867851,
        0.418779155456413
      ],
      [
        -0.9613241019458884,
        -0.6115259178575321,
        -0.282016935621492,
        0.5478098548175881
      ],
      [
        4.535859011067434,
        2.804383289366628,
        1.5421243255304184,
        -0.014675539257213923
      ],
      [
        -22.483878707342054,
        -21.734149971208222,
        -21.158110382073282,
        -20.26308861003649
      ],
      [
        0.7777519653968,
        1.4755617257721154,
        2.476672160896953,
        2.604888982332918
      ],
      [
        0.06318032057265498,
        0.12362222989361607,
        0.17324358860883443,
        0.14905021656823644
      ],
      [
        0.6774480584690952,
        0.6856863591966734,
        0.6785359721683512,
        0.5187019070510787
      ]
    ],
    "limits_uV": [
      1138.294033797888,
      464.05047095517466,
      208.6071614005702,
      680.2046157542086
    ],
    "training": "Brain",
    "threshold_selection": "Eyes"
  },
  "qualification_condition": "Walking",
  "samples": 15360,
  "channels": [
    "A1",
    "A2",
    "A3",
    "A4"
  ],
  "peak_absolute_residual_uV": [
    2234.5724910989265,
    871.6294410037603,
    732.9472107972751,
    2510.5897086030236
  ],
  "samples_over_limit": [
    15360,
    15360,
    15360,
    15360
  ]
};
export const walkingHash = 'b46971b01a220b3a539a8a07cb77275a06031aea85e6bf6efda38b0c9d0e7b1a';

// Only the byte-identical published replay kit is accepted. Locate its NPY members
// using their central directory records (NumPy writes ZIP64 local size fields).
async function readArrays(buffer) {
  const zip = new DataView(buffer);
  let entry = zip.getUint32(buffer.byteLength - 6, true);
  const arrays = {};
  for (let index = 0; index < 4; index++) {
    const compressed = zip.getUint32(entry + 20, true);
    const nameLength = zip.getUint16(entry + 28, true);
    const local = zip.getUint32(entry + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(buffer, entry+46, nameLength));
    entry += 46 + nameLength + zip.getUint16(entry+30,true) + zip.getUint16(entry+32,true);
    if (!['source.npy','measured_uV.npy'].includes(name)) continue;
    const start = local + 30 + zip.getUint16(local+26,true) + zip.getUint16(local+28,true);
    const stream = new Blob([buffer.slice(start,start+compressed)]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const data = await new Response(stream).arrayBuffer();
    const payload = 10 + new DataView(data).getUint16(8,true);
    arrays[name] = new DataView(data,payload);
  }
  return arrays;
}

export async function replayWalking(buffer) {
  const digest = await crypto.subtle.digest('SHA-256',buffer);
  const hex = Array.from(new Uint8Array(digest),b => b.toString(16).padStart(2,'0')).join('');
  if (hex !== walkingHash) throw Error('Select the original Walking.npz from the Cerebro phantom replay package.');
  const arrays = await readArrays(buffer);
  const { weights, limits_uV: limits } = reference.frozen_model;
  const channels = reference.channels.map((name,c) => {
    let peak = 0, failed = 0;
    const predicted = new Float64Array(reference.samples), measured = new Float64Array(reference.samples);
    for (let i = 0; i < reference.samples; i++) {
      let value = weights[0][c];
      for (let j = 0; j < 10; j++) value += arrays['source.npy'].getFloat64(8*(21*i+j),true)*weights[j+1][c];
      predicted[i] = value;
      measured[i] = arrays['measured_uV.npy'].getFloat32(4*(4*i+c),true);
      const error = Math.abs(measured[i]-value);
      if (error > limits[c]) failed++;
      peak = Math.max(peak,error);
    }
    return {name,peak,failed,predicted,measured,limit:limits[c]};
  });
  const reproduced = channels.every((c,i) => c.failed === reference.samples_over_limit[i] &&
    Math.abs(c.peak-reference.peak_absolute_residual_uV[i]) < 1e-7);
  return { channels,reproduced };
}

export function evidenceFor(run) {
  return {schema:'cerebro-phantom-report-v1', revision:reference.revision, recordingSHA256:walkingHash,
    samples:reference.samples, channels:run.channels.map(c => ({
      name:c.name, failed:c.failed, peak_uV:c.peak, limit_uV:c.limit
    }))};
}

export function compareEvidence(candidate, actual) {
  if (!candidate || candidate.schema !== actual.schema || candidate.revision !== actual.revision ||
      candidate.recordingSHA256 !== actual.recordingSHA256 || candidate.samples !== actual.samples)
    throw Error('Report version, recording, revision, or sample count differs.');
  if (!Array.isArray(candidate.channels) || candidate.channels.length !== actual.channels.length)
    throw Error('Reported channel list differs.');
  for (const [index, measured] of actual.channels.entries()) {
    const recorded = candidate.channels[index];
    if (!recorded || recorded.name !== measured.name || recorded.failed !== measured.failed ||
        recorded.limit_uV !== measured.limit_uV || !Number.isFinite(recorded.peak_uV) ||
        Math.abs(recorded.peak_uV-measured.peak_uV) > 1e-7)
      throw Error('Report differs on channel ' + measured.name + '.');
  }
}
