"""Read the host version and Markdown notes from the annotated tag pushed to GitHub."""

import os
import re
import subprocess
import uuid
from pathlib import Path

tag = os.environ["GITHUB_REF_NAME"]
number = r"(?:0|[1-9][0-9]*)"
pre_id = rf"(?:{number}|[0-9]*[a-zA-Z-][0-9a-zA-Z-]*)"
match = re.fullmatch(
    rf"(?:desktop/)?v(?P<version>{number}\.{number}\.{number}(?P<pre>-{pre_id}(?:\.{pre_id})*)?(?:\+[0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*)?)",
    tag,
)
if not match:
    raise SystemExit("Use a SemVer host tag such as desktop/v0.2.0 or v0.2.0-beta.1")

ref = f"refs/tags/{tag}"
if subprocess.check_output(["git", "cat-file", "-t", ref]).strip() != b"tag":
    raise SystemExit("An annotated tag with Markdown release notes is required")

def tag_field(field):
    return subprocess.check_output(
        ["git", "for-each-ref", f"--format=%({field})", ref], encoding="utf-8"
    ).removesuffix("\n")

notes = tag_field("contents").removesuffix(tag_field("contents:signature")).rstrip("\n")
if not notes.strip():
    raise SystemExit("The tag has no release notes")

delimiter = f"NOTES_{uuid.uuid4().hex}"
with Path(os.environ["GITHUB_OUTPUT"]).open("a", encoding="utf-8") as output:
    print(f"version={match['version']}", file=output)
    print(f"prerelease={'true' if match['pre'] else 'false'}", file=output)
    print(f"notes<<{delimiter}\n{notes}\n{delimiter}", file=output)
