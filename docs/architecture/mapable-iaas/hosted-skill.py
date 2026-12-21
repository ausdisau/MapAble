"""Optional hosted Skill demonstration. No live MapAble tools or participant data."""
import os
import json
from pathlib import Path

if os.getenv("MAPABLE_DEMO_API") != "1":
    raise SystemExit("Offline by default. Read the guide before enabling API use.")
from openai import OpenAI

ref = json.loads(Path("skill.json").read_text(encoding="utf-8"))
version = str(ref["default_version"])
if not version.isdecimal():
    raise ValueError("Expected a numbered Skill version")
client = OpenAI(max_retries=0)
response = client.responses.create(
    model=os.environ["OPENAI_MODEL"],
    store=False,
    tools=[{"type": "shell", "environment": {
        "type": "container_auto",
        "skills": [{"type": "skill_reference", "skill_id": ref["id"], "version": version}]
    }}],
    input=("Read the mapable-intelligence Skill. Use only this fictional example. "
           "Example venue has a step-free entry and unknown bathroom access. "
           "Identify the gap and one next step. No live service is connected.")
)
print("Synthetic demonstration only", response.output_text)
