"""Build both products from the current, single Away Golf source tree.

Generated files are disposable; upgrades belong in the source, never dist/.
Golf Event Scorer uses an isolated account and live scoring adapter.
"""
import hashlib
import json
import re
from pathlib import Path
import shutil
import subprocess
ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / 'dist'
FILES = ['draw-print.js', 'cloud-request.js', 'awarded-results.js', 'index.html', 'app.js', 'cloud.js', 'safe-cloud.js', 'shared-positions.js', 'player-substitution.js', 'spreadsheet-import.js', 'course-layout.js', 'organiser-guide.js', 'organiser-guide.html', 'data.js', 'styles.css', 'course-library.js', 'course-categories.js', 'course-locations.js', 'catalogue-review.js', 'supabase.js', 'sw.js', 'manifest.webmanifest', 'away-golf-mascot-mini.png', 'away-golf-woman-mascot.png']

MATCHPLAY_BROWSER_FILES = ['championship-setup.mjs', 'invitation-template.mjs', 'invitation-phone.mjs', 'matchplay-core.js', 'matchplay-session.js', 'tv-winner-shot.js', 'matchplay-view.js',
                           'matchplay-command-basis.mjs', 'matchplay-connection.mjs',
                           'away-matchplay-client.mjs']

def checked_replace(source, old, new, count=-1, *, expected=None, label='product transformation'):
    matches = source.count(old)
    if not matches or (expected is not None and matches != expected):
        raise ValueError(f"{label}: expected {expected or 'at least one'} match, found {matches}: {old[:100]!r}")
    return source.replace(old, new, count)


def checked_sub(pattern, replacement, source, count=0, flags=0):
    result, matches = re.subn(pattern, replacement, source, count=count, flags=flags)
    if not matches:
        raise ValueError(f"Required regular-expression transformation stopped matching: {pattern!r}")
    return result

def build():
    config = json.loads((ROOT / 'products/golf-event-scorer.json').read_text())
    if config['cloudEnabled'] and 'rlkyibpyezzoadowcdre.supabase.co' not in (ROOT / 'products/golf-event-scorer-assets/account-config.js').read_text():
        raise ValueError('Golf Event Scorer must use its own approved backend.')
    imported_base = json.loads((ROOT / 'products/shared-source.json').read_text())
    revision = imported_base['sourceCommit']
    inputs = sorted(set([ROOT / name for name in FILES] + list((ROOT / 'products').rglob('*')) + list((ROOT / 'tools').glob('*.py')) + list((ROOT / 'icons').rglob('*')) + list((ROOT / 'assets').rglob('*')) +
                        [ROOT / 'matchplay' / name for name in MATCHPLAY_BROWSER_FILES]))
    input_hashes = {str(path.relative_to(ROOT)): hashlib.sha256(path.read_bytes()).hexdigest() for path in inputs if path.is_file() and '__pycache__' not in path.parts}
    source_tree_hash = hashlib.sha256(json.dumps(input_hashes, sort_keys=True).encode()).hexdigest()
    parent_commit = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip()
    shared_version = re.search('Version ([0-9.]+)', (ROOT / 'index.html').read_text()).group(1)
    for product in ['away-golf-scorer', 'golf-event-scorer']:
        target = DIST / product
        if target.exists():
            shutil.rmtree(target)
        target.mkdir(parents=True)
        for name in FILES:
            shutil.copy2(ROOT / name, target / name)
        for name in ['icons', 'assets']:
            shutil.copytree(ROOT / name, target / name)
        if product == 'golf-event-scorer':
            draw_file = target / 'draw-print.js'
            draw_source = draw_file.read_text()
            draw_source = checked_replace(draw_source, '${g.division?`<p>${esc(g.division)}</p>`:""}', '${g.division?`<p>${esc(g.division)}</p>`:""}${g.companies?`<p>${esc(g.companies)}</p>`:""}', expected=1, label='printed team company')
            draw_source = checked_replace(draw_source, "${riders.map(player=>`<li>${esc(player.name)}</li>`).join('')}", '${riders.map(player=>`<li>${esc(player.name)}${player.company?`<small class="cartCompany">${esc(player.company)}</small>`:""}</li>`).join(\'\')}', expected=1, label='cart rider company')
            draw_source = checked_replace(draw_source, '.cartSign ul{', '.cartCompany{display:block;margin-top:1mm;font-size:14pt;font-weight:600}\n.cartSign ul{', expected=1, label='cart company text')
            draw_source = checked_replace(draw_source, '   const mascotImages=[];\n   if(riders.some(player=>player.category!=="women"))mascotImages.push(mascotUrl);\n   if(riders.some(player=>player.category==="women"))mascotImages.push(assetUrl(\'./away-golf-woman-mascot.png\'));', '   const mascotImages=riders.map(player=>player.category==="women"\n    ? assetUrl(\'./away-golf-woman-mascot.png\') : mascotUrl);', expected=1, label="one cart mascot per rider")
            draw_source = checked_replace(draw_source, '${oatlands?`<img class="cartClubLogo"', '${blue||oatlands?`<img class="cartClubLogo"', expected=1, label="Oatlands logo on Scorer cart signs")
            draw_source = checked_replace(draw_source, "oatlands||mascotImages.length>1", "blue||oatlands||mascotImages.length>1", expected=1, label="reserve space for the cart logo")
            draw_file.write_text(draw_source)
            for name in ['index.html', 'app.js']:
                source = (target / name).read_text()
                if name == 'app.js':
                    source = checked_replace(source, '    $("#backFromMissingHcp").onclick=()=>nav(returnPage);', '    $("#backFromMissingHcp").onclick=()=>nav(returnPage);\n    for(const column of ["data-late-ga","data-late-playing"]){\n      const fields=[...host.querySelectorAll("["+column+"]:enabled")];\n      fields.forEach((field,index)=>field.onkeydown=event=>{\n        if(event.key!=="Enter"||event.isComposing||event.repeat)return;\n        event.preventDefault();\n        const next=fields[index+1];\n        if(next){next.focus();next.select();}\n        else $("#saveMissingHcp").focus();\n      });\n    }', expected=1, label="move down handicap column on Return")
                    source = checked_replace(source, '      const row=rows[0],comparison=GolfSafeCloud.merge(row.base_data,row.local_data,row.remote_data);', '      const row=rows[0],comparison=GolfSafeCloud.merge(row.base_data,row.local_data,row.remote_data);\n      if(!requestedEventId&&row.kind==="event"&&comparison.conflicts.length&&\n          GolfSafeCloud.equivalentEventCopies(row.local_data,row.remote_data)){\n        await AwayCloud.resolveSafeConflict(row.id,comparison.conflicts.map(field=>({path:field.path,choice:"remote"})));\n        if(store.cloud!==connection)return;\n        store.cloud.restorePublished=true;\n        await syncCloudNow();\n        if(store.cloud!==connection)return;\n        $("#modalShade").classList.remove("open");\n        setCloudMessage("Saved-copy review cleared. Both copies contain the same event information.");\n        return;\n      }', expected=1, label="clear retained formatting-only event review")
                    source = checked_replace(source, '    const edits=new Map(),roleEdits=new Map();', '    const edits=new Map(),roleEdits=new Map();\n    const registrationDraftKey=store.cloud?.eventId ? "ges.registrationDraft:"+store.cloud.eventId+":"+day : "";\n    let recovered, earlierDraft=false;\n    if(registrationDraftKey)try {\n      const draft=JSON.parse(sessionStorage.getItem(registrationDraftKey));\n      if(draft?.baseline===baseline){\n        recovered=draft;\n        teams=draft.teams;\n        for(const [id,edit] of draft.edits)edits.set(id,edit);\n        for(const [id,edit] of draft.roleEdits)roleEdits.set(id,edit);\n        for(const id of draft.removedWithdrawals)removedWithdrawals.add(id);\n      }else if(draft)earlierDraft=true;\n    }catch{}\n    const registrationDirty=()=>edits.size||roleEdits.size||$("#starterTeamAction").value||\n      $("#starterOpening").value!==starterOpeningMode(day,event);\n    const retainRegistrationDraft=()=>{\n      if(!registrationDraftKey)return false;\n      try {\n        if(registrationDirty())sessionStorage.setItem(registrationDraftKey,JSON.stringify({\n          baseline,teams,edits:[...edits],roleEdits:[...roleEdits],removedWithdrawals:[...removedWithdrawals],\n          action:$("#starterTeamAction").value,opening:$("#starterOpening").value\n        }));\n        else if(!earlierDraft)sessionStorage.removeItem(registrationDraftKey);\n        return true;\n      }catch{return false;}\n    };', expected=1, label='retain registration inputs in this tab')
                    source = checked_replace(source, '    $("#starterOpening").value=starterOpeningMode(day,event);', '    $("#starterOpening").value=recovered?.opening??starterOpeningMode(day,event);\n    if(recovered)$("#starterTeamAction").value=recovered.action;\n    $("#starterOpening").onchange=retainRegistrationDraft;', expected=1, label='restore registration selections')
                    source = checked_replace(source, '    const updateCount=()=>{\n      if(replacement', '    const updateCount=()=>{\n      retainRegistrationDraft();\n      if(replacement', expected=1, label='retain edits as they are entered')
                    source = checked_replace(source, '      if((edits.size||roleEdits.size||$("#starterTeamAction").value||$("#starterOpening").value!==starterOpeningMode(day,event))&&!confirm("Close without saving your registration changes?"))return;', '      if(registrationDirty()&&!retainRegistrationDraft()&&!confirm("Close without saving your registration changes?"))return;', expected=1, label='close without discarding recoverable edits')
                    source = checked_replace(source, '        await saveStarterRegistration(day,baseline,changes,$("#starterOpening").value,openNow,teamChanges,roleChanges);\n        close();', '        await saveStarterRegistration(day,baseline,changes,$("#starterOpening").value,openNow,teamChanges,roleChanges);\n        if(registrationDraftKey)try{sessionStorage.removeItem(registrationDraftKey);}catch{}\n        close();', expected=1, label='clear local registration draft after successful upload')
                    source = checked_replace(source, 'data-hcpcategory="women">Women</button></div>', 'data-hcpcategory="women">Women</button>${W.event.locked||W.gaUpdateOnly?"":\'<button type="button" class="soft" id="searchAddWomen" aria-expanded="false">Search and Add Women</button>\'}</div>', expected=1, label='bulk women review trigger')
                    source = checked_replace(source, "    $$('[data-hcpcategory]').forEach(button=>button.onclick=", "    bindScorerWomenReview(day,allIds,()=>{\n      gaInputs.forEach(storeGaValue);\n      recalculateChangedGa();\n    });\n    $$('[data-hcpcategory]').forEach(button=>button.onclick=", expected=1, label='connect bulk women review')
                    source = checked_replace(source, '    (event.gaCategories ||= {})[id]=category;\n    for(const key of Object.keys(event.teeHandicaps||{})){', '    (event.gaCategories ||= {})[id]=category;\n    (event.confirmedHandicapCategories ||= {})[id]=true;\n    for(const key of Object.keys(event.teeHandicaps||{})){', expected=1, label='remember explicit category changes')
                    source = checked_replace(source, 'control.onchange = () => { existing?.call(control); refreshLabel(); };', 'control.onchange = () => { (W.event.confirmedHandicapCategories ||= {})[control.dataset.eventgacategory]=true; existing?.call(control); refreshLabel(); };', expected=1, label='remember explicit category selections')
                    source = checked_replace(source, '    delete event.eventRoster;', '    const companies=Object.fromEntries((sourceEvent?.eventRoster || []).flatMap(row=>{\n      const company=String(row.details?.company??"").trim();\n      return company ? [[String(row.id),company]] : [];\n    }));\n    if(Object.keys(companies).length)event.playerCompanies=companies;\n    delete event.eventRoster;', expected=1, label='publish only imported company labels')
                    source = checked_replace(source, 'return {number:gi+1,name:setup.providedTeams', 'return {number:gi+1,companies:scorerTeamCompanies(g,day,setup.providedTeams?.[gi]?.name),name:setup.providedTeams', expected=1, label='team company print model')
                    source = checked_replace(source, 'slot:i+1, name:missing?', "slot:i+1, company:missing?'':scorerPlayerCompany(id,day), name:missing?", expected=1, label='cart company print model')
                    source = checked_replace(source, '     ${providedTeam?.division ? `<div>${esc(providedTeam.division)}</div>` : ""}', '     ${providedTeam?.division ? `<div>${esc(providedTeam.division)}</div>` : ""}\n     ${scorerTeamCompanyHtml(remaining,day,providedTeam?.name)}', expected=1, label='groups and teams company')
                    source = checked_replace(source, '              <small>Tee time ${esc(groupTeeTime(day,index,event,setup))}</small>', '              ${scorerTeamCompanyHtml(eligible,day,teamLabel(team,index))}\n              <small>Tee time ${esc(groupTeeTime(day,index,event,setup))}</small>', expected=1, label='registration team company')
                    source = checked_replace(source, ' — GROUP ${ctx.groupIndex + 1}</div><div class="phoneGroup">', ' — GROUP ${ctx.groupIndex + 1}</div>${scorerTeamCompanyHtml(g,day)}<div class="phoneGroup">', expected=1, label='player team card company')
                    source = checked_replace(source, '    return { event, players, courses };', '    for (const course of courses) delete course.planningPending;\n    return { event, players, courses };', expected=1, label='exclude planner-only course flag from published plans')
                    source = checked_replace(source, '<td>${esc(value(field.local))}</td><td>${esc(value(field.remote))}</td>', '${scorerReviewDifferenceCells(field,fieldName,value)}', expected=1, label='show only differing saved copy fields')
                    source = checked_replace(source, '            const hcp=formatPlayingHandicap(playing);', '            if(stated){\n              stated.placeholder=generic?"18":"";\n              stated.classList.toggle("genericPlanningPlaceholder",generic);\n            }\n            const hcp=formatPlayingHandicap(playing);', expected=1, label='clear generic placeholder when GA applies')
                    source = checked_replace(source, '        const hole=team.slot||team.hole;', '        const hole=team.slot||team.hole;\n        const awaitingVirtual=!ambrose&&count===3&&$("#starterTeamAction").value==="virtual";\n        const savedGroup=setup.groups?.findIndex(group=>{\n          const real=group.filter(id=>id!=null&&String(id)!==NO_PARTNER_ID).map(String);\n          return real.length===3&&real.every(id=>members.includes(id));\n        });\n        const virtualId=!ambrose&&count===3&&members.length===3?setup.shortTeams?.[savedGroup]?.virtualPlayer:null;\n        const virtualNotice=awaitingVirtual?"Virtual Golfer will be allocated when you save registration.":\n          virtualId?"Virtual Golfer: "+eventPlayerName(virtualId,day):"";', expected=1, label='find virtual allocation for check-in card')
                    source = checked_replace(source, '          <div class="groupPlayers">${players}</div>', '          ${virtualNotice?`<div class="vpAssignment"><b>${esc(virtualNotice)}</b></div>`:""}\n          <div class="groupPlayers">${players}</div>', expected=1, label='show virtual allocation on check-in card')
                    source = checked_replace(source, 'Publish the revised Day ${day} teams', 'Publish the revised${+event.days>1?" Day "+day:""} teams', expected=1, label='omit day in single-day draw confirmation')
                    source = checked_replace(source, '"Save registration and open all Day "+day+" scorecards now?"', '"Save registration and open all"+(+event.days>1?" Day "+day:"")+" scorecards now?"', expected=1, label='omit day in single-day scoring confirmation')
                    source = checked_replace(source, '    const save=async openNow=>{', '    const reviewRequired=()=>Boolean(store.cloud?.eventId&&GolfSafeCloud.saveHealth(store.cloud.eventId).conflicts);\n    const reviewMessage="Registration has not been saved online. Resolve the event’s conflict using Review Saved Copies, then reopen Player Registration in this tab.";\n    if(reviewRequired())status.textContent=reviewMessage;\n    else if(earlierDraft)status.textContent="Registration changed online since the earlier local draft. Check the current players and handicaps before entering changes.";\n    const save=async openNow=>{\n      if(reviewRequired()){\n        status.textContent=reviewMessage;\n        status.scrollIntoView({block:"nearest"});\n        return;\n      }', expected=1, label='check for a saved-copy conflict before confirming the draw')
                    source = checked_replace(source, '    const teamsSaved = Boolean(setup.saved);', '    const teamsSaved = Boolean(setup.saved);\n    const handicapTeams = groups.map(group=>group.filter(id=>id!=null&&String(id)!==NO_PARTNER_ID));', expected=1, label='handicap grid team order')
                    source = checked_replace(source, 'Tick Plus for a plus-handicap player.</span></div><span>', 'Tick Plus for a plus-handicap player. Press Return to move to the next player.</span></div><span>', expected=1, label='handicap keyboard guidance')
                    source = checked_replace(source, '<div class="dailyHandicapGrid">${ids\n         .filter((x) => String(x) !== NO_PARTNER_ID)\n         .map((id) => {', '${handicapTeams.map(team=>`<div class="dailyHandicapGrid">${team.map((id) => {', expected=1, label='one handicap grid per team')
                    source = checked_replace(source, '.join("")}</div></div>`\n     : ""\n }\n ${shortTeamRuleLines', '.join("")}</div>`).join("")}</div>`\n     : ""\n }\n ${shortTeamRuleLines', expected=1, label='finish handicap grids')
                    source = checked_replace(source, '    if ($("#saveGroups")) $("#saveGroups").onclick = () => {', '    if(window.GES_PLANNER_CONTEXT && !window.GES_PLANNER_CONTEXT.liveEvent && !store.cloud?.eventId) bindScorerDraftTeamControls(day);\n    else if ($("#saveGroups")) $("#saveGroups").onclick = () => {', expected=1, label='bind draft team controls')
                    source = checked_replace(source, 'data-dailyhcp="${id}" value=', 'data-dailyhcp="${id}" class="${isGenericPlayingHandicap(id,day) ? \'genericPlanningHcp\' : \'\'}" title="${isGenericPlayingHandicap(id,day) ? \'Generic planning handicap\' : \'Playing handicap\'}" value=', expected=1, label='mark generic daily handicap')
                    source = checked_replace(source, '          const id = String(inp.dataset.dailyhcp),', '          if(window.GES_PLANNER_CONTEXT && !window.GES_PLANNER_CONTEXT.liveEvent && !store.cloud?.eventId) {\n            saveScorerDraftDailyHandicap(day, inp);\n            return;\n          }\n          const id = String(inp.dataset.dailyhcp),', expected=1, label='save the selected tee handicap from the draft grid')
                    source = checked_replace(source, 'p.details?.teamNumber]', '(p.details?.teamNumber || (/^(?:team\\s+)?[1-9]\\d*$/i.test(String(p.details?.team || "").trim()) ? p.details.team : ""))]', expected=1, label='numbered team title from intake')
                    source = checked_replace(source, 'store.event.eventRoster?.some(p=>p.details?.teamNumber)', 'store.event.eventRoster?.some(p=>p.details?.teamNumber || /^(?:team\\s+)?[1-9]\\d*$/i.test(String(p.details?.team || "").trim()))', expected=1, label='detect customer numbers')
                    source = checked_replace(source, 'method==="shotgun"||useCustomerNumbers?', 'method==="shotgun"||useCustomerNumbers||(window.GES_TEAM_IMPORT&&(store.event.loadedPlayerLists?.length||store.event.strokeIntakeMode&&store.event.strokeIntakeMode!=="members"))?', expected=1, label='customer draw access')
                    source = checked_replace(source, 'store.event.strokeIntakeMode||useCustomerNumbers?"Set per Customer’s instructions"', 'store.event.strokeIntakeMode||useCustomerNumbers||store.event.loadedPlayerLists?.length?"Set per Customer’s instructions"', expected=1, label='customer draw label')
                    source = checked_replace(source, 'useCustomerNumbers ? openArrangedTeamImport(day,true) : openProvidedDraw(day)', 'useCustomerNumbers ? openArrangedTeamImport(day,true) : method==="shotgun" ? openProvidedDraw(day) : openArrangedTeamImport(day,false,true)', expected=1, label='customer draw recovery')
                    source = checked_replace(source, 'function openArrangedTeamImport(day, fromCustomer = false)', 'function openArrangedTeamImport(day, fromCustomer = false, customerPaste = false)', expected=1, label='customer paste mode')
                    source = checked_replace(source, "<h2>Paste Arranged Teams${event.days>1?' — Day '+day:''}</h2><p>", '<h2>${customerPaste?"Set per Customer’s instructions":"Paste Arranged Teams"}${event.days>1?\' — Day \'+day:\'\'}</h2>${customerPaste?"<p>Paste the customer’s Team and Name columns, including their headings. Review the teams before applying them to this event.</p>":""}<p>', expected=1, label='customer paste instructions')
                    source = checked_replace(source, '<small>AWAY GOLF EVENTS PLAYED</small>', '<small>${esc(window.GES_PLANNER_CONTEXT ? (window.GES_PLANNER_CONTEXT.group.name + " Events Played").toUpperCase() : "AWAY GOLF EVENTS PLAYED")}</small>', expected=2, label="customer player history heading")
                    source = checked_replace(source, '      $("#modalContent").innerHTML = `<div class="playerListHead"><div><small>MASTER PLAYER LIST</small><h2>${existing ? "Edit Player List" : "Create Player List"}</h2><p>Name the list and tick every player to include.</p></div></div><label>Player List name<input id="namedPlayerListName" maxlength="60" value="${esc(existing?.name || "")}" placeholder="e.g. Volunteers\' Ambrose"></label><div class="namedPlayerChecklist">${players.map((person) => `<label><input type="checkbox" data-listplayer="${esc(person.id)}" ${selected.has(String(person.id)) ? "checked" : ""}><span><b>${esc(person.name)}</b><small>${esc(person?.noOfficialHandicap ? "No Official Handicap" : person.golfLink || "")}</small></span></label>`).join("") || "<p>No active players are available.</p>"}</div><div class="ownerAccountActions"><button class="primary" id="saveNamedPlayerList">Save Player List</button><button class="soft" id="backToPlayerLists">Back</button></div>`;\n', '      $("#modalContent").innerHTML = `<div class="playerListHead"><div><small>MASTER PLAYER LIST</small><h2>${existing ? "Edit Player List" : "Create Player List"}</h2><p>Name the list and tick every player to include.</p></div></div><label>Player List name<input id="namedPlayerListName" maxlength="60" value="${esc(existing?.name || "")}" placeholder="e.g. Volunteers\' Ambrose"></label><div class="rowBtns"><button type="button" class="soft" id="selectAllListPlayers">Select all</button><button type="button" class="soft" id="clearAllListPlayers">Clear all</button></div><div class="namedPlayerChecklist">${players.map((person) => `<label><input type="checkbox" data-listplayer="${esc(person.id)}" ${selected.has(String(person.id)) ? "checked" : ""}><span><b>${esc(person.name)}</b><small>${esc(person?.noOfficialHandicap ? "No Official Handicap" : person.golfLink || "")}</small></span></label>`).join("") || "<p>No active players are available.</p>"}</div><div class="ownerAccountActions"><button class="primary" id="saveNamedPlayerList">Save Player List</button><button class="soft" id="backToPlayerLists">Back</button></div>`;\n      $("#selectAllListPlayers").onclick = () => $$("[data-listplayer]").forEach(box => box.checked = true);\n      $("#clearAllListPlayers").onclick = () => $$("[data-listplayer]").forEach(box => box.checked = false);\n', expected=1, label="customer player list and profile")
                    source = checked_replace(source, '  <div class="threeCols"><div class="col"><h3>Available Players <span>${available.length}</span></h3><div id="av"></div></div><div class="col"><h3 class="inviteHeading">Invited <span>${invited.length}</span>${invited.some((p) => W.invites.get(String(p.id)) === "awaiting") ? \'<button type="button" class="allGreenBtn" id="wizardAllGreen">✓ All Green</button>\' : ""}</h3><div id="inv"></div></div><div class="col"><h3>Confirmed Field <span>${confirmed.length}</span></h3><div id="conf"></div></div></div><div class="status">${status}</div>`;\n', '  <div class="threeCols"><div class="col"><h3>Available Players <span>${available.length}</span><small> (incl Virtual player if needed)</small></h3><div id="av"></div></div><div class="col"><h3 class="inviteHeading">Invited <span>${invited.length}</span>${invited.some((p) => W.invites.get(String(p.id)) === "awaiting") ? \'<button type="button" class="allGreenBtn" id="wizardAllGreen">✓ All Green</button>\' : ""}</h3><div id="inv"></div></div><div class="col"><h3>Confirmed Field <span>${confirmed.length}</span></h3><div id="conf"></div></div></div><div class="status">${status}</div>`;\n', expected=1, label="customer player list and profile")
                source = checked_replace(checked_replace(source, 'Away Golf Scorer', config['name'], expected=None, label='build transformation 38'), 'Away Golf', config['name'], expected=None, label='build transformation 38')
                if name == 'app.js':
                    join_status = '      setQuickJoinStatus(`${rows[0].event_name} found. Select your name.`);'
                    matchplay_route = '''      if (rows[0].event_type === "matchplay") {
        location.href = "matchplay.html?join=" + encodeURIComponent(code);
        return;
      }
'''
                    source = checked_replace(source, join_status, matchplay_route + join_status, expected=1,
                                             label='Scorer Match Play invitation route')
                    source = checked_replace(source, 'awayGolf', config['storagePrefix'], expected=None, label='storage namespace')
                if name == 'index.html':
                    source = checked_replace(source, 'name="app-version" content="' + shared_version + '"', 'name="app-version" content="' + config['version'] + '"', expected=1, label='backup version metadata')
                    source = checked_replace(source, 'Golf Event Scorer • Version ' + shared_version, 'Golf Event Scorer • ' + config['version'], expected=1, label='build transformation 41')
                    source = checked_replace(source, '<main id="app">', '<aside role="status" style="padding:12px;background:#fff1c2">Development — event planning, publishing and player scoring.</aside><main id="app">', expected=1, label='build transformation 42')
                    source = checked_replace(source, '</head>', '<link rel="icon" type="image/png" sizes="192x192" href="icons/icon-192.png"><link rel="apple-touch-icon" href="icons/icon-192.png"><link rel="stylesheet" href="blue-theme.css"></head>', expected=1, label='build transformation 43')
                    source = checked_replace(source, '<main id="app">', '<a class="productGroupsLink" href="groups.html">Groups & Organiser Accounts</a><a class="productGroupsLink" href="roster.html">Group Players · Online</a><main id="app">', expected=1, label='build transformation 44')
                    source = checked_replace(source, 'content="#18543a"', 'content="#164c83"', expected=1, label='build transformation 45')
                if name == 'index.html':
                    source = checked_replace(source, '<script src="cloud.js', '<script src="account-config.js"></script><script src="cloud.js', expected=1, label='build transformation 47')
                    source = checked_replace(source, 'placeholder="Search players or GolfLink"', 'placeholder="Search saved players by name or Golf Registration number" aria-describedby="gesPlayerSearchHelp"', expected=1, label='build transformation 48')
                    source = checked_replace(source, '<input id="playerSearchMain"', '<div class="gesPlayerGuidance"><p id="gesPlayerInstructions">Record the names and Golf Registration numbers (where applicable) of each golfer in your group here.</p><p id="gesPlayerSearchHelp">Search only checks players already saved in this app. It does not look up Golf Registration numbers or handicaps on external websites.</p></div><input id="playerSearchMain"', expected=1, label='build transformation 49')
                    source = checked_replace(source, "Today's Special Rules", 'Golf Event Rules', expected=1, label='build transformation 50')
                    source = checked_replace(source, '</body>', '<script src="account-config.js"></script><script type="module" src="player-guidance.mjs"></script></body>', expected=1, label='build transformation 51')
                if name == 'app.js':
                    source = checked_replace(source, '        role: "organiser",\n        eventId: String(eventId),', '        role: "organiser",\n        guestOrganiser: Boolean(window.GES_GUEST_ROUTE),\n        eventId: String(eventId),', expected=1, label='set guest role before first save')
                    source = checked_replace(source, '  function openGuestOrganiserAccess() {', '  function openGuestOrganiserAccess() {\n    if(window.GES_GUEST_ROUTE){$("#modalShade").classList.add("open");return renderGuestOrganiserClaim();}', expected=1, label='guest entry always claims invitation')
                    source = checked_replace(source, '  async function createGuestOrganiserInvitation() {', '  async function createGuestOrganiserInvitation() {\n    if(!store.cloud?.eventId)return alert("Publish this event preview first, then create its Guest Organiser invitation.");', expected=1, label='delegate a published event')
                    source = checked_replace(source, f'Give the invited organiser these two codes. They press <b>Guest Organiser</b> on {config["name"]} and enter both.', 'Send the guest both codes and the <a href="guest.html" target="_blank" rel="noopener">Guest Organiser sign-in page</a>. The guest requests a sign-in link by email, opens it on their device, then enters both codes.', expected=1, label='explain Scorer guest invitation delivery')
                    source = checked_replace(source, '  function renderCoursesAdmin() {', '  function renderCoursesAdmin() { gesRenderLinkedList("courses");return;', expected=1, label='build transformation 53')
                    source = checked_replace(source, '  function renderPlayersAdmin() {', '  function renderPlayersAdmin() { gesRenderLinkedList("players");return;', expected=1, label='build transformation 54')
                    source = checked_replace(source, '  function renderPlayerExperience() {', (ROOT / 'products/golf-event-scorer-linked-lists.js').read_text() + '\n  function renderPlayerExperience() {', expected=1, label='build transformation 55')
                    source = checked_replace(source, '  function renderPlayerExperience() {', (ROOT / 'products/golf-event-scorer-preview-selector.js').read_text() + '\n  function gesRenderPlayerExperience() {', expected=1, label='build transformation 56')
                    source = checked_replace(source, '  function courseDetail(id, requestedCardTee = "", requestedCategory = "") {', '  function courseDetail(id, requestedCardTee = "", requestedCategory = "") {\n    if(!window.GES_PLANNER_CONTEXT){location.href="courses.html";return;}\n', expected=1, label='build transformation 58')
                    source = checked_replace(source, 'const all = activeCourses().filter(', 'const all = (window.GES_PLANNER_CONTEXT ? store.courses : activeCourses()).filter(', expected=1, label='include pending course choices')
                    source = checked_replace(source, 'class="courseNamePick" data-pickcourse="${c.id}"', 'class="courseNamePick" ${c.planningPending ? "disabled" : ""} data-pickcourse="${c.id}"', expected=1, label='disable pending course choices')
                    source = checked_replace(source, '<b>${esc(c.name)}</b>${c.region ? `<small>${esc(c.region)}</small>` : ""}</button><button type="button" class="courseFavToggle', '<b>${esc(c.name)}</b>${c.planningPending ? "<small>Data being prepared — not yet accessible</small>" : c.region ? `<small>${esc(c.region)}</small>` : ""}</button><button type="button" class="courseFavToggle', expected=1, label='pending course explanation')
                    source += '\n' + (ROOT / 'products/golf-event-scorer-accepted-card.js').read_text()
                    start = source.index('  function addPlayer(')
                    end = source.index('  let masterCourseLibrary', start)
                    source = source[:start] + (ROOT / 'products/golf-event-scorer-player-details.js').read_text() + '\n' + source[end:]
                    start = source.index('  function editPlayerProfile(')
                    end = source.index('  function renderPlayersAdmin()', start)
                    source = source[:start] + '  function editPlayerProfile(id, status = "") { gesPlayerDetails(id, status); }\n' + checked_replace(source[start:end], 'function editPlayerProfile(', 'function gesHandicapProfile(', 1, expected=1, label='build transformation 66') + source[end:]
                    source = checked_replace(source, '<small>AWAY GOLF EVENT RULES</small>', '', expected=1, label='build transformation 69')
                    source = checked_replace(source, '<h3>Today’s Rules</h3>', '', expected=1, label='build transformation 70')
                    source = checked_replace(checked_replace(source, 'GOLF ID / GOLFLINK NUMBER', 'GOLF REGISTRATION NO', expected=None, label='build transformation 71'), 'GolfLink number', 'Golf Registration number', expected=None, label='build transformation 71')
                    source = checked_replace(source, '<span>AWAY GOLF</span>', '<span>GOLF EVENT SCORER</span>', expected=1, label='build transformation 73')
                    source = checked_replace(source, 'esc(store.event?.name || "Today\'s Rules")', 'esc(store.event?.name ? store.event.name + " Golf Event Rules" : "Golf Event Rules")', expected=1, label='build transformation 74')
                    source = checked_replace(source, 'rounds,competitions:leaderboardDefinitions()', 'rounds,individualScores:scorerIndividualScores(event),competitions:leaderboardDefinitions()', expected=1, label='Scorer individual result history')
                    source = checked_replace(source, '  if (installFederalRidgeHistoryBaseline())', (ROOT / 'products/golf-event-scorer-course-import.js').read_text() + '\n  if (installFederalRidgeHistoryBaseline())', expected=1, label='build transformation 76')
                if name == 'app.js':
                    source = checked_replace(source, '    const saved = persistStore();', '    const saved = persistStore();\n    if(saved && window.GES_PLANNER_CONTEXT && store.event && !store.cloud?.eventId)window.GES_PLANNER_CONTEXT.autoSave?.(store.event);', expected=1, label='build transformation 79')
                    source = checked_replace(source, 'const storeValue = (inp, markManual = true) => {', 'const storeValue = (inp, markManual = true) => {\n      if(inp.dataset.deemedPreview) return;', expected=1, label='skip unsaved tee previews')
                    source = checked_replace(source, 'const stageDeemed=input=>{', 'const previewDeemed=bindScorerDeemedHandicapPreview(day,W.event,inputs);\n    const stageDeemed=input=>{', expected=1, label='bind deemed preview')
                    source = checked_replace(source, 'if(!input.validity.valid)return;\n      const {id,value,plus}=readDeemedHandicapInput(input);', 'if(!input.validity.valid){previewDeemed(input);return;}\n      const {id,value,plus}=readDeemedHandicapInput(input);', expected=1, label='restore preview on invalid entry')
                    source = checked_replace(source, 'else (W.event.deemedHandicapDraft ||= {})[id]=Number(value)*(plus?-1:1);', 'else (W.event.deemedHandicapDraft ||= {})[id]=Number(value)*(plus?-1:1);\n      previewDeemed(input);', expected=1, label='preview typed handicaps')
                    source = checked_replace(source, 'input.oninput=()=>stageDeemed(input);', 'previewDeemed(input);\n      input.oninput=()=>stageDeemed(input);', expected=1, label='preview saved drafts')
                    source = checked_replace(source, 'checked=drafts[id]<0;', 'checked=drafts[id]<0;\n          previewDeemed(input);', expected=1, label='preview imported handicaps')
                    source = checked_replace(source, 'Use the selected playing tee for each player.', 'Entries preview on the selected playing tee. Click Set Handicap to apply them.', expected=1, label='explain deemed handicap preview')
                    source = checked_replace(source, '  function getMasterCourseLibrary() {', '  function getMasterCourseLibrary() { return null;', expected=1, label='build transformation 80')
                    source = checked_replace(source, '  function renderCoursesAdmin() {', '  function renderCoursesAdmin() {\n    if(window.GES_PLANNER_CONTEXT){$("#coursesPage").innerHTML=`<div class="card ges-approved-courses"><h2>Approved Golf Courses</h2><p>Courses are checked and maintained by the owner.</p><a href="groups.html?group=${window.GES_PLANNER_CONTEXT.group.id}#setup">Add Golf Courses — request owner approval</a><ul>${window.GES_PLANNER_CONTEXT.courses.map(c=>`<li>${esc(c.name)}</li>`).join("")}</ul></div>`;return;}\n', expected=1, label='build transformation 81')
                    source = checked_replace(source, '  function courseDetail(id, requestedCardTee = "", requestedCategory = "") {', '  function courseDetail(id, requestedCardTee = "", requestedCategory = "") {\n    if(window.GES_PLANNER_CONTEXT){gesShowAcceptedCard(course(id));return;}\n', expected=1, label='build transformation 82')
                    source = checked_replace(source, '  function addCourse(returnId) {', '  function addCourse(returnId) {\n    if(window.GES_PLANNER_CONTEXT){location.href="groups.html?group="+window.GES_PLANNER_CONTEXT.group.id+"#setup";return;}\n', expected=1, label='build transformation 83')
                    source = checked_replace(source, '  function renderPlayersAdmin() {', '  function renderPlayersAdmin() {\n    if(window.GES_PLANNER_CONTEXT){$("#playersPage").innerHTML=`<h2>Group Players</h2><a href="roster.html?group=${window.GES_PLANNER_CONTEXT.group.id}">Open Group Players</a><p>Return to your group to reopen saved event drafts.</p>`;return;}\n', expected=1, label='build transformation 84')
                    source = checked_replace(source, '  function openWizard() {', '  function openWizard() {\n    if(window.GES_PLANNER_CONTEXT&&!window.GES_PLANNER_CONTEXT.openingForm)return gesOpenNewEvent();', expected=1, label='new event requires a fresh save destination')
                    source = checked_replace(source, '  function openMyEvents() {', '  function openMyEvents() {\n    if(window.GES_PLANNER_CONTEXT)return gesOpenMyEvents();', expected=1, label='open group event library')
                    source = checked_replace(source, '  function continueWorkspaceEvent(id) {', '  function continueWorkspaceEvent(id) {\n    if(window.GES_PLANNER_CONTEXT)return gesContinueWorkspaceEvent(id);', expected=1, label='continue by selected event identity')
                    source = checked_replace(source, '  function renderWizard() {', '  function renderWizard() {\n    const title=$("#wizardShade h2");if(title)title.textContent=W.newEvent?"Create New Event":"Modify Event";', expected=1, label='truthful existing event heading')
                    source = checked_replace(source, '  if (installFederalRidgeHistoryBaseline())', (ROOT / 'products/golf-event-scorer-workspace.js').read_text() + '\n  if (installFederalRidgeHistoryBaseline())', expected=1, label='group event library controller')
                    source = checked_replace(source, '  if (installFederalRidgeHistoryBaseline())', (ROOT / 'products/golf-event-scorer-planner-hooks.js').read_text() + '\n  if (false && installFederalRidgeHistoryBaseline())', expected=1, label='build transformation 85')
                    source = checked_replace(source, '$("#wizardManagePlayers").onclick = () => {', '$("#wizardManagePlayers").onclick = () => {\n      if(window.GES_PLANNER_CONTEXT){if(W.step===1)syncEventFields();if(!W.event.name)return alert("Enter an event name and save your draft before opening Group Players.");saveWizardDraft();window.GES_PLANNER_CONTEXT.save(structuredClone(store.event)).then(()=>location.href="roster.html?group="+window.GES_PLANNER_CONTEXT.group.id).catch(e=>alert(e.message));return;}', expected=1, label='build transformation 86')
                    source = checked_replace(source, '$("#wizardAddPlayer").onclick = () => {', '$("#wizardAddPlayer").onclick = () => {\n      if(window.GES_PLANNER_CONTEXT){if(!W.event.name)return alert("Enter an event name and save your draft before opening Group Players.");saveWizardDraft();window.GES_PLANNER_CONTEXT.save(structuredClone(store.event)).then(()=>location.href="roster.html?group="+window.GES_PLANNER_CONTEXT.group.id).catch(e=>alert(e.message));return;}', expected=1, label='build transformation 87')
                    source = checked_replace(source, '    !store.event &&', '    !window.GES_PLANNER_CONTEXT && !store.event &&', expected=1, label='build transformation 88')
                    source = checked_replace(source, '    !isPlayerDevice() &&', '    !window.GES_PLANNER_CONTEXT && !isPlayerDevice() &&', expected=1, label='build transformation 89')
                    source = checked_replace(source, '  function enforceAuthoritativeOatlandsCard() {', '  function enforceAuthoritativeOatlandsCard() { return false;', expected=1, label='build transformation 90')
                    source = checked_replace(source, '  function repairIncompleteOatlandsCard() {', '  function repairIncompleteOatlandsCard() { return false;', expected=1, label='build transformation 91')
                    source = checked_replace(source, 'Math.min(60,+$("#weField").value+1)', 'Math.min(window.GES_PLANNER_CONTEXT?.group.golfer_count || 200,200,+$("#weField").value+1)', expected=1, label='build transformation 92')
                    source = checked_replace(source, 'max="60" value="${W.event.fieldSize}"', 'max="${Math.min(window.GES_PLANNER_CONTEXT?.group.golfer_count || 200,200)}" value="${W.event.fieldSize}"', expected=1, label='build transformation 94')
                    source = checked_replace(source, '    W.event.fieldSize = +$("#weField").value || 8;', '    W.event.fieldSize = Math.min(window.GES_PLANNER_CONTEXT?.group.golfer_count || 200,200,Math.max(1,+$("#weField").value || 8));', expected=1, label='build transformation 95')
                    source = checked_replace(source, '    nav("teamsPage");\n  }\n\n  function pairKey', '    nav("teamsPage");\n    if(window.GES_PLANNER_CONTEXT)window.GES_PLANNER_CONTEXT.save(structuredClone(store.event)).catch(e=>alert("Online save did not complete: "+e.message));\n  }\n\n  function pairKey', expected=1, label='build transformation 96')
                    source = checked_replace(source, '      fieldSize: 8,', '      fieldSize: Math.min(8,window.GES_PLANNER_CONTEXT?.group.golfer_count || 8),', expected=2, label='build transformation 97')
                    source = checked_replace(source, '      return;\n    }\n    const retryNeeded =', '      return;\n    }\n    const retryNeeded =', expected=1, label='build transformation 99')
                    source = checked_replace(source, '      $("#updateCloudEvent").onclick = updateCloudEvent;', '      const link=document.createElement("a");link.href="player.html?join="+encodeURIComponent(store.cloud.joinCode);link.textContent="Open Player Joining Page";link.className="productGroupsLink";host.append(link);const deviceHelp=document.createElement("p");deviceHelp.className="gesDeviceHelp";deviceHelp.innerHTML=`<b>Use another organiser device</b><br>Open Golf Event Scorer on the tablet or PC, sign in with the same organiser account and open this event through <a href="groups.html">Groups &amp; Organiser Accounts</a>. No tablet code is needed.`;if(!isGuestOrganiser())host.append(deviceHelp);\n      $("#updateCloudEvent").onclick = updateCloudEvent;', expected=1, label='build transformation 102')
                    source = checked_replace(source, 'data-wpinactive="${p.id}"', '${window.GES_PLANNER_CONTEXT ? "hidden" : ""} data-wpinactive="${p.id}"', expected=1, label='build transformation 103')
                    source = checked_replace(source, '  function editPlayerProfile(id, status = "") { gesPlayerDetails(id, status); }', '  function editPlayerProfile(id, status = "") { if(window.GES_PLANNER_CONTEXT){location.href="roster.html?group="+window.GES_PLANNER_CONTEXT.group.id+"&player="+encodeURIComponent(id);return;}gesPlayerDetails(id, status); }', expected=1, label='build transformation 104')
                    source = checked_replace(source, 'data-wpreactivate="${p.id}"', '${window.GES_PLANNER_CONTEXT ? "hidden" : ""} data-wpreactivate="${p.id}"', expected=1, label='build transformation 105')
                    source = checked_replace(source, '>Archive</button></div>`', '>Archive</button><button class="deletePublishedEvent" data-deletepublishedevent="${esc(x.id)}" data-deletename="${esc(x.name || "Golf Event Scorer Event")}">Delete</button></div>`', expected=1, label='build transformation 108')
                    start = source.index('      $$("[data-archivepublishedevent]").forEach(')
                    end = source.index('      $("#claimOrganiserTablet").onclick', start)
                    delete_handler = checked_replace(checked_replace(checked_replace(source[start:end], 'data-archivepublishedevent', 'data-deletepublishedevent', expected=1, label='build transformation 111'), 'dataset.archivepublishedevent', 'dataset.deletepublishedevent', expected=1, label='build transformation 111'), 'dataset.archivename', 'dataset.deletename', expected=1, label='build transformation 111')
                    confirm_start = delete_handler.index('            if (!confirm(')
                    confirm_end = delete_handler.index('            button.disabled', confirm_start)
                    delete_handler = delete_handler[:confirm_start] + '            if (prompt(`Permanently delete ${eventName} and all its online scores and publication? Group players are kept. Type the exact event name to confirm:`) !== eventName) return;\n' + delete_handler[confirm_end:]
                    delete_handler = checked_replace(checked_replace(checked_replace(checked_replace(delete_handler, 'AwayCloud.archiveEvent(eventId)', 'AwayCloud.deleteEvent(eventId,eventName)', expected=1, label='build transformation 115'), 'Archiving…', 'Deleting…', expected=1, label='build transformation 115'), '"Archive"', '"Delete"', expected=1, label='build transformation 115'), 'could not be archived', 'could not be deleted', expected=1, label='build transformation 115')
                    delete_handler = checked_replace(delete_handler, '              forgetPublishedEvent(eventId);', '              const deletedWorkspaceIds=store.eventWorkspace.filter(r=>String(r.cloud?.eventId||r.event?.cloudEventId||r.event?.pastCloudEventId||"")===String(eventId)).map(r=>String(r.id));\n              workspaceShrinkAuthorised=true;\n              store.eventWorkspace=store.eventWorkspace.filter(r=>String(r.cloud?.eventId||r.event?.cloudEventId||r.event?.pastCloudEventId||"")!==String(eventId));\n              if(String(store.cloud?.eventId||store.event?.cloudEventId||store.event?.pastCloudEventId||"")===String(eventId)){store.event=null;store.activeEventId=null;}\n              forgetPublishedEvent(eventId);', expected=1, label='purge deleted published workspace')
                    delete_handler = checked_replace(delete_handler, '              await openPublishedEvents();', '              if(writeLocalStore()===false)throw Error("The event was deleted online; local cleanup needs a fresh app tab.");\n              for(const workspaceId of deletedWorkspaceIds.length?deletedWorkspaceIds:[null])window.GES_RETIRE_LOCAL_EVENT?.({liveId:eventId,workspaceId,deleted:true});\n              await openPublishedEvents();', expected=1, label='purge deleted published recovery copies')
                    source = source[:end] + delete_handler + source[end:]
                    source = checked_replace(source, '      closeCloudConnection();\n      forgetOrganiserEvent();\n      workspaceShrinkAuthorised=true;', '      if(cloudEventId)store.eventWorkspace=store.eventWorkspace.filter(item=>String(item.id)!==workspaceId);\n      closeCloudConnection();\n      forgetOrganiserEvent();\n      workspaceShrinkAuthorised=true;', expected=1, label='remove cloud archived local workspace')
                    source = checked_replace(source, '      applyDeviceRole();\n      renderHome();\n      renderPlayerExperience();\n      renderLeaderboard();\n      nav("home");\n      setCloudMessage("Completed event archived', '      if(cloudEventId)globalThis.window?.GES_RETIRE_LOCAL_EVENT?.({draftId:window.GES_PLANNER_CONTEXT?.event?.id,workspaceId,liveId:cloudEventId});\n      applyDeviceRole();\n      renderHome();\n      renderPlayerExperience();\n      renderLeaderboard();\n      nav("home");\n      setCloudMessage("Completed event archived', expected=1, label='clean archived event recovery copies')
                    source = checked_replace(source, 'JSON.stringify(durableStore));', 'JSON.stringify(globalThis.window?.GES_STORAGE?.compactWorkspace(durableStore)||durableStore));', expected=1, label='single canonical local event copy')
                    source = checked_replace(source, 'JSON.parse(localStorage.getItem("golfEventScorer13") || "null")', '(globalThis.window?.GES_STORAGE?.restoreWorkspace(JSON.parse(localStorage.getItem("golfEventScorer13") || "null")) || JSON.parse(localStorage.getItem("golfEventScorer13") || "null"))', expected=2, label='restore canonical local event')
                    source = checked_replace(source, 'if(scorecardUpdateProtected || ["scoring","verify","fullCardEntry","finalEntry","ambrosePending"].includes(store.event?.playerRoundMode))', 'if(document.getElementById("wizardShade")?.classList.contains("open") || window.GES_PLANNER_CONTEXT?.savePending || scorecardUpdateProtected || ["scoring","verify","fullCardEntry","finalEntry","ambrosePending"].includes(store.event?.playerRoundMode))', expected=1, label='protect editor during app update')
                    source = checked_replace(source, '  function openAppStorage() {', '''  window.GES_UPDATE_BLOCKED=({manual=false}={})=>{
    const id=store.cloud?.eventId;
    const health=AwayCloud.saveHealth?.(id,store.event?.cancelledRounds);
    if(scorecardUpdateProtected||cloudBusy||window.GES_PLANNER_CONTEXT?.savePending||
      ["scoring","verify","fullCardEntry","finalEntry","ambrosePending"].includes(store.event?.playerRoundMode))
      return "Close the editor or let the current save finish before loading the update.";
    if(health?.conflicts||health?.blocked) return "Open Review Saved Copies to resolve the saved changes before updating.";
    if(health?.pendingCards) return "A scorecard is waiting to upload. Check App Storage before updating.";
    if(health?.pendingPlans&&(!manual||!GolfSafeCloud.hasDurablePendingPlan(id)))
      return "An event plan is waiting to upload. Check App Storage before updating.";
    return "";
  };
  function openAppStorage() {''', expected=1, label='guard manual app update')
                    source = checked_replace(source, '  function openAppStorage() {', '  function openAppStorage() {\n    const draftRows=window.GES_STORAGE?.draftStorageRecords()||[];', expected=1, label='draft storage inventory')
                    source = checked_replace(source, '/13$/.test(key)?"Players, courses and event workspace"', '/^golfEventScorer13(?::|$)/.test(key)?(window.GES_STORAGE?.storageAreaLabel(key,value)||"Saved group workspace"):/WorkspaceJournal/.test(key)?"Legacy workspace recovery":key==="gesSafeDrafts.v1"?"Draft plans and uploads"', expected=1, label='accurate scoped storage categories')
                    source = checked_replace(source, '<h3>Saved cards and plans</h3>', '<h3>Draft plans and uploads</h3>${draftRows.map(row=>`<article class="storageRecord"><b>${esc(row.name)}</b><p>${esc(row.status)} · ${size(row.bytes)}</p></article>`).join("")||"<p>No saved draft recovery copies.</p>"}<h3>Saved cards and plans</h3>', expected=1, label='visible draft upload status')
                    source = checked_replace(source, 'Confirmed online recovery copies expire after 30 days. TEST-event copies stay on this device until removed; reopening the test can create new copies.', 'Confirmed online recovery copies expire after seven days. TEST-event copies stay on this device until removed; reopening the test can create new copies.', expected=1, label='current retention wording')
                    # A successful localStorage setItem atomically replaces the full
                    # workspace. Keep legacy unique journals recoverable on read,
                    # then retire the duplicate after the primary write succeeds.
                    start = source.index('  function writeWorkspaceJournal() {')
                    end = source.index('  function markSupersededTab()', start)
                    source = source[:start] + "  function writeWorkspaceJournal() { const saved=readWorkspaceJournal()?.data; const records=store.eventWorkspace||[]; const contains=e=>!e||[store.event,...records.map(r=>r.event)].some(other=>GolfSafeCloud.equal(e,other)); if(workspaceShrinkAuthorised||!saved||((saved.eventWorkspace||[]).every(r=>records.some(current=>String(current.id)===String(r.id)&&GolfSafeCloud.equal(r,current)))&&contains(saved.event)))localStorage.removeItem(AWAY_GOLF_WORKSPACE_JOURNAL_KEY); workspaceShrinkAuthorised = false; }\n\n" + source[end:]
                    source = checked_sub('([\\"\\\'])(golfEventScorer[A-Za-z0-9_]+)\\1', lambda m: '(' + repr(m.group(2)) + ' + (window.GES_PLANNER_CONTEXT ? ":"+window.GES_PLANNER_CONTEXT.group.id : window.GES_GUEST_ROUTE ? ":guest" : ""))', source)
                (target / name).write_text(source)
            seed = (ROOT / 'data.js').read_text()
            seed = json.loads(seed.removeprefix('window.AWAY_SEED=').rstrip(';\n'))
            seed['players'] = []
            (target / 'data.js').write_text('window.AWAY_SEED=' + json.dumps(seed) + ';\n')
            (target / 'cloud.js').write_text((ROOT / 'products/golf-event-scorer-assets/live-cloud.js').read_text())
            safe = (target / 'safe-cloud.js').read_text()
            safe = checked_replace(safe, 'retentionMs=30*24*60*60*1000', 'retentionMs=7*24*60*60*1000', expected=1, label='bounded verified recovery retention')
            # An unknown base is not a verified upload; preserve it indefinitely.
            safe = checked_replace(safe, '!s.reviewedFrom){delete records[k]', '!s.reviewedFrom&&s.acknowledged===true){delete records[k]', expected=1, label='protect unacknowledged copies')
            safe = checked_replace(safe, '    if(kind==="event"&&Array.isArray(data?.courses))', '    if(kind==="event"&&Array.isArray(data?.players))for(const player of data.players){\n      if(!object(player))continue;\n      const ga=player.ga;\n      const number=typeof ga==="number"||(typeof ga==="string"&&ga.trim())?Number(ga):NaN;\n      player.ga=Number.isFinite(number)?number:null;\n      delete player.identityLabel;\n    }\n    if(kind==="event"&&Array.isArray(data?.courses))', expected=1, label="normalise equivalent roster data before comparison")
            # Compare against the opening snapshot to distinguish an online
            # withdrawal from an addition made on this device before first sync.
            safe = checked_replace(safe, '  function remember(k,data,revision,kind)', '''  function firstEventComparison(local,remote,opened){
    const base={},incoming={...local};
    for(const field of ["players","courses"]){
      if(!Array.isArray(local?.[field])||!Array.isArray(remote?.[field]))continue;
      const openingIds=new Set((opened?.[field]??[]).map(record=>String(record.id)));
      const byId=new Map(local[field].map(record=>[String(record.id),record]));
      const onlineIds=new Set(remote[field].map(record=>String(record.id)));
      incoming[field]=remote[field].map(record=>byId.get(String(record.id))??record);
      base[field]=[];
      for(const [id,record] of byId){
        if(onlineIds.has(id)||openingIds.has(id))continue;
        incoming[field].push(record);
        // An ID-only ancestor makes the online absence a record-level
        // choice in both the browser and the existing server resolver.
        const ancestor={id:record.id};
        base[field].push(equal(ancestor,record)?{...ancestor,name:null}:ancestor);
      }
    }
    return {base,incoming};
  }
  function remember(k,data,revision,kind)''', expected=1, label='empty merge baseline for newly opened event lists')
            safe = checked_replace(safe, 'const local=copy(s.pending===undefined?data:s.pending),base=s.virgin?undefined:copy(s.base);', 'const local=safeData(kind,s.pending===undefined?data:s.pending);', expected=1, label='compare canonical local snapshot')
            safe = checked_replace(safe, '      const result=merge(base,local,remote.data);', '      const {base,incoming}=s.virgin&&kind==="event"?firstEventComparison(local,remote.data,s.base):{base:s.virgin?undefined:safeData(kind,s.base),incoming:local};\n      const result=merge(base,incoming,remote.data);', expected=1, label='merge unacknowledged event lists on upload')
            safe = checked_replace(safe, '    const result=merge(s.virgin?undefined:s.base,s.pending?merge(s.base,local,s.pending).data:local,remote);', '    const staged=s.pending?merge(s.base,local,s.pending).data:local;\n    const {base,incoming}=s.virgin&&kind==="event"?firstEventComparison(staged,remote,s.base):{base:s.virgin?undefined:s.base,incoming:staged};\n    const result=merge(base,incoming,remote);', expected=1, label='merge unacknowledged event lists on refresh')
            safe = checked_replace(safe, 'await retain(id,kind,day,player,s,remote,result,local,base);', '{\n        if(s.virgin&&kind==="event"&&equal(safeData(kind,s.pending),local))s.pending=copy(incoming);\n        await retain(id,kind,day,player,s,remote,result,incoming,base);\n      }', expected=1, label='retain online roster membership during upload review')
            safe = checked_replace(safe, 's.pending=copy(local);s.conflict={event_id:id,kind,day,player_id:player,base:s.virgin?null:s.base,local,remote,revision,fields:result.conflicts}', 's.pending=copy(incoming);s.conflict={event_id:id,kind,day,player_id:player,base:base??null,local:incoming,remote,revision,fields:result.conflicts}', expected=1, label='retain the baseline and incoming copy used to detect conflicts')
            safe = checked_replace(safe, 'remote={data:row.event_data,revision:row.revision};', 'remote={data:safeData(kind,row.event_data),revision:row.revision};', expected=1, label='compare canonical fresh online event')
            safe = checked_replace(safe, 's.base=copy(acknowledged);s.revision=ackRevision;', 's.base=safeData(kind,acknowledged);s.revision=ackRevision;', expected=1, label='retain canonical save baseline')
            safe = checked_replace(safe, 'if(equal(s.pending,local))delete s.pending;', 'if(equal(safeData(kind,s.pending),local))delete s.pending;', expected=1, label='clear only the acknowledged pending upload')
            safe = checked_replace(safe, 'retryStorageRecord,merge,equal,install,', 'retryStorageRecord,merge,equal,equivalentEventCopies:(left,right)=>equal(safeData("event",left),safeData("event",right)),install,', expected=1, label='check retained event copies for semantic equivalence')
            safe = checked_replace(safe, '    messageNode.textContent=messages.join(" ");\n    const scorecardExit=document.querySelector(".page.active #playerExperience");', '''    const scorecardExit=document.querySelector(".page.active #playerExperience");
    node.classList.toggle("quietScorecardStatus",Boolean(scorecardExit));
    let cardWarning="";
    if(scorecardExit){
      if(storageFailures.size)cardWarning="Phone storage error";
      else if(counts.conflicts||counts.blocked||/copies need organiser review/i.test(cloudStatus))cardWarning="Tell your organiser";
      else if(/round cancelled/i.test(cloudStatus))cardWarning="Round cancelled";
      else if(globalThis.navigator?.onLine===false||/offline/i.test(cloudStatus))
        cardWarning=counts.pendingCards?"Saved offline":"Offline";
      else if(/will retry|retrying|sync delayed|refresh delayed/i.test(cloudStatus))cardWarning="Sync delayed";
      else if(measuredBytes>=4*1024*1024)cardWarning="Storage nearly full";
    }
    messageNode.textContent=scorecardExit?cardWarning:messages.join(" ");
    messageNode.title=cardWarning?messages.join(" "):"";''', expected=1, label='quiet active scorecard sync status')
            (target / 'safe-cloud.js').write_text(safe)
            manifest = json.loads((target / 'manifest.webmanifest').read_text())
            manifest.update(name=config['name'], short_name=config['shortName'], id='./', start_url='./groups.html', theme_color='#164c83', background_color='#edf4fc')
            (target / 'manifest.webmanifest').write_text(json.dumps(manifest))
            sw = checked_sub('const CACHE = "[^"]+";', 'const CACHE = "golf-event-scorer-' + config['version'] + '-' + revision[:12] + '";', (target / 'sw.js').read_text())
            sw = checked_replace(sw, 'x.startsWith("away-golf-")', 'x.startsWith("golf-event-scorer-")', expected=1, label='build transformation 130')
            (target / 'sw.js').write_text(sw + '\nimportScripts("./owner-notifications-sw.js");\n')
            branding = ROOT / 'products/golf-event-scorer-assets'
            if branding.exists():
                for path in branding.rglob('*'):
                    if path.is_file():
                        destination = target / path.relative_to(branding)
                        destination.parent.mkdir(parents=True, exist_ok=True)
                        shutil.copy2(path, destination)
        if product == 'golf-event-scorer':
            matchplay = target / 'matchplay'
            matchplay.mkdir()
            for name in MATCHPLAY_BROWSER_FILES:
                shutil.copy2(ROOT / 'matchplay' / name, matchplay / name)
            planner = (target / 'index.html').read_text()
            # A new planner must fetch the script for the same release.
            release_query = '?v=' + config['version']
            planner = checked_sub('<script src="app.js[^\\"]*"></script>', '<script type="module" src="planner.mjs' + release_query + '"></script>', planner)
            planner_module = target / 'planner.mjs'
            planner_module.write_text(checked_replace(planner_module.read_text(), "await import('./app.js');", "await import('./app.js" + release_query + "');", expected=1, label='planner app release URL'))
            planner = checked_replace(planner, '<button id="saveEventDraft"', '<button type="button" class="soft" id="plannerRequestHelp">Request Help</button><button id="saveEventDraft"', expected=1, label='build transformation 142')
            planner = checked_replace(planner, '<aside role="status"', '<aside id="plannerAccount" role="status"', expected=1, label='build transformation 143')
            planner = checked_replace(planner, 'Development — event planning, publishing and player scoring.', 'Loading your approved group…', expected=1, label='build transformation 144')
            planner = checked_replace(planner, 'style="padding:12px;background:#fff1c2"', 'style="padding:12px;background:#dceaf8;color:#0b2e59"', expected=1, label='build transformation 145')
            planner = checked_replace(planner, '<a class="productGroupsLink" href="groups.html">', '<a class="productGroupsLink planner-back" href="groups.html">Back to Event Planning · ', expected=1, label='build transformation 146')
            (target / 'planner.html').write_text(planner)
            player = (target / 'index.html').read_text()
            player = checked_sub('<script src="app.js[^\\"]*"></script>', '<script type="module" src="player-entry.mjs"></script>', player)
            player = checked_replace(player, '<aside role="status" style="padding:12px;background:#fff1c2">Development — event planning, publishing and player scoring.</aside>', '', expected=1, label='build transformation 150')
            player = checked_replace(player, '<h1>Join an Golf Event Scorer Event</h1>', '<h1>Join an Event using Golf Event Scorer</h1>', expected=1, label='build transformation 151')
            (target / 'player.html').write_text(player)
            (target / 'guest.html').write_text(player.replace('src="player-entry.mjs"','src="guest-entry.mjs"'))
            entry = checked_sub('<script src="app.js[^\\"]*"></script>', '<script type="module" src="entry.mjs"></script>', (target / 'index.html').read_text())
            (target / 'index.html').write_text(entry)
        if product == 'golf-event-scorer':
            version_banner = '<div class="ges-release-version" aria-label="App version" style="background:#dceeff;color:#123c69;text-align:right;padding:4px 14px;font:600 12px/1.5 system-ui,sans-serif">Version ' + config['version'] + '</div>'
            for page in target.rglob('*.html'):
                html = page.read_text()
                html = re.sub(
                    r'(<script\b[^>]*?\bsrc=")((?:\./)?[\w./-]+\.(?:js|mjs))(?:\?v=[\w.-]+)?"',
                    lambda match: match[1] + match[2] + release_query + '"',
                    html,
                )
                html = checked_sub('(<body\\b[^>]*>)', lambda match: match.group(1) + version_banner, html, count=1, flags=re.IGNORECASE)
                page.write_text(html)
        if product == 'golf-event-scorer':
            worker = target / 'sw.js'
            files = ['./'] + ['./' + p.relative_to(target).as_posix() for p in sorted(target.rglob('*')) if p.is_file() and p.name not in ('sw.js','build-info.json')]
            source = worker.read_text()
            source = re.sub(r'const FILES = \[.*?\];', 'const FILES = ' + json.dumps(files, indent=2) + ';', source, count=1, flags=re.S)
            worker.write_text(source)
        provenance = {'product': product, 'importedBase': imported_base, 'sourceParentCommit': parent_commit, 'sourceTreeHash': source_tree_hash, 'sharedSourceVersion': shared_version, 'productVersion': config['version'] if product == 'golf-event-scorer' else shared_version, 'inputHashes': input_hashes, 'sourceHashes': {name: hashlib.sha256((ROOT / name).read_bytes()).hexdigest() for name in FILES}}
        (target / 'build-info.json').write_text(json.dumps(provenance, indent=2) + '\n')
    print('Built dist/away-golf-scorer and dist/golf-event-scorer')
if __name__ == '__main__':
    build()
