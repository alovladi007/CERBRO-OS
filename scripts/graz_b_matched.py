"""Offline equal-size training sensitivity for the five-session Graz B study."""
import argparse
from hashlib import sha256
import json
from pathlib import Path

import numpy as np

from graz_b import read, private, ensure, design, labels, predict, PROTOCOL

DRAWS = 250
RESAMPLES = 20_000
NAMES = ("base", "extraScreen", "extraFeedback")


def samples(y, session, rng):
    base, screen, feedback = [], [], []
    for side in (-1, 1):
        for day in (1, 2, 3):
            eligible = np.flatnonzero((session == day) & (y == side))
            ensure(len(eligible) >= 20, "Insufficient trials in a training cell")
            pick = rng.choice(eligible, size=20, replace=False)
            if day == 3:
                feedback.extend(pick)
            else:
                base.extend(pick[:10])
                screen.extend(pick[10:])
    return [np.array(a) for a in (base, base+screen, base+feedback)]


def participant(blocks, rng):
    ensure(len(blocks) == 5, "Expected five sessions")
    train = blocks[0]+blocks[1]+blocks[2]
    test = blocks[3]+blocks[4]
    y, truth = labels(train), labels(test)
    session = np.repeat([1, 2, 3], [len(b) for b in blocks[:3]])
    inputs = [(design(train, w, 0), design(test, w, 0)) for w in (1, 2)]
    scores = np.empty((2, DRAWS, 3))
    for j in range(DRAWS):
        for k, idx in enumerate(samples(y, session, rng)):
            for i, (x, held) in enumerate(inputs):
                pred = predict(x[idx], y[idx], held)
                scores[i, j, k] = np.mean([(pred[truth == side] == side).mean() for side in (-1, 1)])
    return scores


def contrast(values, draws):
    per_person = values.mean(axis=1)
    per_draw = values.mean(axis=0)
    ensure(abs(per_person.mean()-per_draw.mean()) < 1e-12, "Inconsistent averaging")
    def interval(a):
        return np.quantile(a, [.025, .975]).tolist()
    return dict(change=float(per_person.mean()), participant95=interval(per_person[draws].mean(axis=1)),
                sampling95=interval(per_draw), improved=int((per_person > 1e-12).sum()),
                declined=int((per_person < -1e-12).sum()), positiveDraws=int((per_draw > 1e-12).sum()))


def study(root):
    people, audit, _ = read(private(root))
    tests = sum(b["retained"] for b in audit[3:])
    ensure(len(people) == 9 and tests == 2241, "Test sample changed")
    rng = np.random.default_rng(20261220)
    scores = np.stack([participant(p, rng) for p in people])
    draws = np.random.default_rng(20261221).integers(len(people), size=(RESAMPLES, len(people)))
    results = {}
    for i, key in enumerate(("pre", "post")):
        values = scores[:, i]
        results[key] = dict(scores=dict(zip(NAMES, values.mean(axis=(0, 1)).tolist())),
                            session=contrast(values[:, :, 2]-values[:, :, 1], draws),
                            size=contrast(values[:, :, 1]-values[:, :, 0], draws))
    return dict(schema="cerbro-graz-b-matched-v1", sourceProtocol=PROTOCOL,
                scriptSha256=sha256(Path(__file__).read_bytes()).hexdigest(),
                participants=len(people), testTrials=tests, draws=DRAWS, resamples=RESAMPLES,
                training=[40, 80, 80], fits=int(scores.size), decisions=tests*DRAWS*6, results=results)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    print(json.dumps(study(parser.parse_args().root), allow_nan=False, indent=2))
