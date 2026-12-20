"""Check the in-browser Sleep-EDF reader against SciPy on private verified inputs."""
from pathlib import Path
import argparse
import json
import subprocess
import numpy as np
import sleep_cassette as sc
from sleep_pairs import module
from physionet_fetch import ensure, private


def run(root):
    root = private(root)
    repo = Path(__file__).resolve().parents[1]
    index = (root/"index").read_bytes()
    ensure(module(index) == (repo/"web/lib/sleep-pairs.mjs").read_text(), "Pair digest manifest differs")
    test = r"""
        import { readFile } from 'node:fs/promises';
        import { openNight, spectrum } from './web/lib/sleep-epoch.mjs';
        const files=await Promise.all(process.argv.slice(1).map(async p=>new Blob([await readFile(p)])));
        const {labels,epoch}=await openNight(files);
        const chosen=Array.from(new Set([0,1,2,3,labels.length-1,...Array.from(new Set(labels),s=>labels.indexOf(s))]));
        const results=chosen.map(i=>{
          const row=epoch(i);
          return {i,spans:row.leads.map(x=>x.span),features:row.leads.map(x=>{
            const r=spectrum(x.data);
            return [...r.map(b=>b.log),...r.map(b=>b.fraction)];
          })};
        });
        console.log(JSON.stringify({labels,results}));
    """
    count = 0
    for spec in sc.inventory(index).values():
        a, b = [root/Path(spec[k][0]).name for k in ("PSG", "Hypnogram")]
        if not a.exists():
            continue
        result = json.loads(subprocess.check_output(["node", "--input-type=module", "-e", test, a, b], cwd=repo))
        blocks, scale, offset = sc.header(a.read_bytes())
        expected = sc.annotation(b.read_bytes(), len(blocks))
        np.testing.assert_array_equal([sc.STAGES[k] for k in result["labels"]], expected)
        for row in result["results"]:
            x = blocks[row["i"]].reshape(3, 3000)*scale[:, None]+offset[:, None]
            np.testing.assert_allclose(np.ptp(x, axis=1), row["spans"], atol=1e-11)
            np.testing.assert_allclose(sc.spectral(x), row["features"], rtol=1e-10, atol=1e-11)
            count += 1
    ensure(count, "Provide the original PSG and hypnogram in the verified directory")
    print(count, "windows verified,", count*36, "matched spectral features")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    run(parser.parse_args().root)
