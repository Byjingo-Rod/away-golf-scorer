"""Assemble the private Match Play test site from the current Scorer build."""
import argparse
import json
from pathlib import Path
import shutil
import subprocess

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument("output", type=Path)
output = parser.parse_args().output.resolve()
preview = root / "tools/championship-preview"
product = root / "dist/golf-event-scorer"
subprocess.run(["python3", str(root / "tools/build-products.py")], check=True, cwd=root)

output.mkdir(parents=True, exist_ok=True)
for name in [
    "styles.css", "blue-theme.css", "matchplay.css", "tv-winner-shot.css", "group-api.mjs",
    "course-approval.mjs", "storage-maintenance.mjs",
    "away-golf-mascot-mini.png", "away-golf-woman-mascot.png",
    "assets/oatlands-sixth-hole.jpg", "assets/oatlands-sixth-hole-tv.jpg",
    "assets/tv-hill-golfer.webp", "assets/tv-hill-woman.webp", "assets/tv-oatlands-logo.webp",
]:
    target = output / name
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(product / name, target)
shutil.copytree(product / "matchplay", output / "matchplay", dirs_exist_ok=True)
shutil.copy2(root / "matchplay/matchplay-model.mjs", output / "matchplay")
server = output / "matchplay/server"
server.mkdir(exist_ok=True)
for name in ["scorer-matchplay", "matchplay-handler", "matchplay-service", "matchplay-publication", "stroke-invitation-email"]:
    shutil.copy2(root / f"matchplay/server/{name}.mjs", server)
shutil.copy2(preview / "fixtures.json", output)

fixtures = json.loads((preview / "fixtures.json").read_text())
version = json.loads((root / "products/golf-event-scorer.json").read_text())["version"]
runtime = (preview / "runtime.mjs").read_text()
runtime = runtime.replace("import('./scorer-matchplay.mjs')", f"import('./scorer-matchplay.mjs?v={version}')")
(output / "runtime.mjs").write_text(runtime)
landing = (preview / "index.html").read_text()
for key, value in [
    ("version", version), ("group", fixtures["group"]),
    ("scratch", fixtures["drafts"][0]["id"]), ("handicap", fixtures["drafts"][1]["id"]),
]:
    landing = landing.replace("{{" + key + "}}", value)
for name in ["index.html", "groups.html", "player.html"]:
    (output / name).write_text(landing)

matchplay = (product / "matchplay.html").read_text()
for line in [
    '  <link rel="manifest" href="manifest.webmanifest">\n',
    '<script src="supabase.js"></script>\n', '<script src="cloud-request.js"></script>\n',
    '<script src="account-config.js"></script>\n',
]:
    matchplay = matchplay.replace(line, "")
matchplay = matchplay.replace('src="scorer-matchplay.mjs"', f'src="runtime.mjs?v={version}"')
matchplay = matchplay.replace('<main class="ges-matchplay-main">',
    '<main class="ges-matchplay-main">\n'
    f'  <p class="card">Private test · Version {version} · Sample data · Emails simulated</p>')
matchplay = matchplay.replace('>Spectator link</a>', ' target="_blank" rel="noopener">Spectator link</a>')
(output / "matchplay.html").write_text(matchplay)

client = (product / "scorer-matchplay.mjs").read_text()
client = client.replace("localStorage.getItem(key)", "sessionStorage.getItem(key)")
client = client.replace("localStorage.setItem(key,result.token)", "sessionStorage.setItem(key,result.token)")
client = client.replace("localStorage.getItem(tokenKey", "sessionStorage.getItem(tokenKey")
client = client.replace("storage:localStorage", "storage:sessionStorage")
client = client.replace("Sent to provider", "Simulated send").replace(" sent to provider", " simulated").replace(
    " invitations accepted by the email provider.", " sample invitations processed.")
client = client.replace("    item.append(text,button);", """    const open = Object.assign(document.createElement('a'), {
      href:'matchplay.html?join='+encodeURIComponent(publication.playerCode||row.code), target:'_blank', rel:'noopener',
      textContent:'Open test scorecard'
    });
    item.append(text,open,button);""")
(output / "scorer-matchplay.mjs").write_text(client)
