"""Read-only project audit checks. Run using the backend virtual environment."""
import concurrent.futures
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(__file__).resolve().parent


def run(name, command, cwd, timeout=240):
    result = subprocess.run(command, cwd=cwd, capture_output=True, text=True,
                            encoding="utf-8", errors="replace", timeout=timeout)
    if not name.endswith("npm-audit"):
        (OUT / f"{name}.txt").write_text(result.stdout + result.stderr, encoding="utf-8")
    return result


def dependency_audit(component):
    result = run(f"{component}-npm-audit", ["npm.cmd", "audit", "--json"], ROOT / component)
    data = json.loads(result.stdout)
    (OUT / f"{component}-npm-audit.json").write_text(json.dumps(data, indent=2), encoding="utf-8")
    summary = {
        "component": component,
        "exit_code": result.returncode,
        "counts": data.get("metadata", {}).get("vulnerabilities"),
        "direct": [{"name": name, "severity": item["severity"], "fix": item["fixAvailable"]}
                   for name, item in data.get("vulnerabilities", {}).items() if item.get("isDirect")],
    }
    print(json.dumps(summary), flush=True)
    return summary


def static_checks():
    result = run("dashboard-eslint", ["npm.cmd", "run", "lint"], ROOT / "dashboard")
    print(json.dumps({"check": "dashboard-eslint", "exit_code": result.returncode,
                      "output": result.stdout[-12000:] + result.stderr[-2000:]}), flush=True)
    return {"exit_code": result.returncode}


def build():
    # Separate build tree keeps the developer's running .next directory intact.
    build_root = Path(tempfile.mkdtemp(prefix=".audit-build-", dir=ROOT.parent))
    target = build_root / "dashboard"
    shutil.copytree(ROOT / "dashboard", target,
                    ignore=shutil.ignore_patterns("node_modules", ".next", "out", ".env*", "*.log"))
    source_modules = ROOT / "dashboard" / "node_modules"
    link = target / "node_modules"
    subprocess.run(["cmd.exe", "/c", "mklink", "/J", str(link), str(source_modules)],
                   check=True, capture_output=True)
    result = run("dashboard-build", ["npm.cmd", "run", "build"], target)
    summary = {"check": "dashboard-production-build", "exit_code": result.returncode,
               "build_directory": str(target), "output": result.stdout[-7000:] + result.stderr[-3000:]}
    print(json.dumps(summary), flush=True)
    (OUT / "dashboard-build-summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    # Detach the dependency junction before removing this script's build copy.
    if (build_root.resolve().parent == ROOT.parent.resolve()
            and build_root.name.startswith(".audit-build-")
            and link.is_junction()
            and link.resolve() == source_modules.resolve()):
        os.rmdir(link)
        shutil.rmtree(build_root)


if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "build":
        build()
    else:
        with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
            jobs = [pool.submit(dependency_audit, c) for c in ("dashboard", "mobile")]
            jobs.append(pool.submit(static_checks))
            results = [job.result() for job in jobs]
        (OUT / "checks-summary.json").write_text(json.dumps(results, indent=2), encoding="utf-8")
