"""Secondary analyses prespecified after seeing the primary results. See MOTOR-IMAGERY-CONTROLS.md."""
import numpy as np
from scipy.special import expit

AMENDMENT = "a3783afdc8ddfcac3a8a8c0ab19dc210f2731038"


def inputs(rows, extended):
    return np.stack([np.concatenate([r["sequence"],r["pre"]] + ([r["post"]] if extended else []))
                     for r in rows])


def fit_logistic(train, extended):
    x = inputs(train, extended)
    y = np.array([r["label"] == 1 for r in train],float)
    mu, sd = x.mean(axis=0), x.std(axis=0)
    sd[sd < 1e-10] = 1.
    def design(a):
        return np.column_stack([np.ones(len(a)), (a-mu)/sd])
    z = design(x)
    penalty = np.diag([0.] + [10.]*x.shape[1])
    w = np.zeros(z.shape[1])
    for _ in range(50):
        p = expit(z@w)
        gradient = z.T@(p-y) + penalty@w
        hessian = (z.T*(p*(1-p)))@z + penalty
        step = np.linalg.solve(hessian,gradient)
        w -= step
        if np.max(np.abs(step)) < 1e-11:
            return lambda rows: design(inputs(rows,extended))@w
    raise ValueError("Logistic fit did not converge")


def diagnose(train, test, decoders):
    rows = [r for person in test for r in person]
    previous = np.array([r["sequence"][0] for r in rows])
    y = np.array([r["label"] for r in rows])
    predictions = {k:decoders[k](rows) for k in ("post","pre")}
    by_transition = {}
    for name,mask in [("repeat",previous==y), ("switch",previous==-y)]:
        by_transition[name] = dict(total=int(mask.sum()), **{
            key:int(np.sum((pred==y) & mask)) for key,pred in predictions.items()})
    losses = []
    for extended in (False,True):
        predict = fit_logistic(train,extended)
        losses.append(np.array([np.logaddexp(0.,-np.array([r["label"] for r in p])*predict(p)).mean()
                                for p in test]))
    gain = losses[0]-losses[1]
    means = np.random.default_rng(414).choice(gain,size=(10000,len(gain))).mean(axis=1)
    return dict(status="exploratory",amendment=AMENDMENT,transitions=by_transition,
                controlLoss=float(losses[0].mean()),extendedLoss=float(losses[1].mean()),
                improvement=float(gain.mean()),bootstrap95=np.quantile(means,[.025,.975]).tolist())
