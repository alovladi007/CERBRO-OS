"""Render an AWS Batch job-definition request locally. Never registers or submits."""
import argparse
import json
import re


def definition(research_account, commercial_account, digest):
    if (not all(re.fullmatch(r"[0-9]{12}", n) for n in (research_account, commercial_account))
            or research_account == commercial_account or not re.fullmatch("[a-f0-9]{64}", digest)):
        raise ValueError("Provide two distinct account IDs and an approved SHA-256 image digest")
    image = f"{research_account}.dkr.ecr.us-east-1.amazonaws.com/cerbro-pair@sha256:{digest}"
    return dict(jobDefinitionName="cerbro-research-synthetic-pair", type="container",
                platformCapabilities=["EC2"], timeout=dict(attemptDurationSeconds=600),
                retryStrategy=dict(attempts=1), tags=dict(Plane="research", Data="synthetic"),
                containerProperties=dict(
                    image=image, user="10001:10001", privileged=False, readonlyRootFilesystem=True,
                    linuxParameters=dict(tmpfs=[dict(containerPath="/tmp", size=512,
                                                     mountOptions=["rw","nosuid","nodev","mode=1777"])]),
                    environment=[dict(name="HOME", value="/tmp"),dict(name="PYTHONDONTWRITEBYTECODE",value="1")],
                    command=["python","/opt/cerbro/neuro_pair.py","--device","cuda"],
                    resourceRequirements=[dict(type=k,value=v) for k,v in
                                          (("GPU","1"),("VCPU","2"),("MEMORY","8192"))]))


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for arg in ("research_account", "commercial_account", "digest"):
        p.add_argument(arg)
    print(json.dumps(definition(**vars(p.parse_args())), indent=2))
