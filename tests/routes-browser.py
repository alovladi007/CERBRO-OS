"""Exercise workspace routes at desktop and mobile widths with external requests blocked."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


web = Path(__file__).resolve().parents[1] / "web"
server = ThreadingHTTPServer(("127.0.0.1", 4701), partial(Quiet, directory=web))
Thread(target=server.serve_forever, daemon=True).start()
origin = "http://127.0.0.1:4701/"
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_BIN"), args=["--no-sandbox"])
    try:
        for width in [1440, 390]:
            errors = []
            page = browser.new_page(viewport={"width": width, "height": 900}, service_workers="block")
            page.on("pageerror", lambda exc: errors.append(str(exc)))
            page.route("**/*", lambda r: r.continue_() if r.request.url.startswith(origin) else r.abort())
            page.goto(origin + "app/")
            page.locator("#main h1").wait_for()
            routes = page.evaluate("""async () => {
              const {ROUTES} = await import('./js/main.mjs');
              const {TABS} = await import('./js/views/lab.mjs');
              const {LABS} = await import('../lib/research-labs.mjs');
              return [...ROUTES.map(r=>r.id), 'overview/plan', 'overview/operations', 'overview/observation', 'library/notebook', 'library/monitor', 'library/exchange', ...TABS.map(([id])=>'lab/'+id),
                ...LABS.map(r=>'research-labs/'+r.id), 'research-labs/mouse-forecast', 'research-labs/human-eeg', 'research-labs/brainvision','research-labs/physionet','research-labs/motor-imagery','research-labs/eeg-transfer','research-labs/connectome','research-labs/sleep-validation',
                 'research-labs/graz-b','research-labs/cross-task',
                 'research-labs/cue-sensitivity','research-labs/sleep-sensitivity',
                 'research-labs/neonatal-agreement','research-labs/aneurysm-review','research-labs/ivygap-agreement','research-labs/dallas-forecast','research-labs/camri-validation','research-labs/cork-continuity','research-labs/session-review','research-labs/mri-review','research-labs/paired-followup','research-labs/reproduce','research-labs/imagery-calibration',
                 'research-labs/epi-phantom','research-labs/sleep-stage-mix','research-labs/sleep-review-budget','research-labs/routing-native','research-labs/sleep-routing',
                 'research-labs/study-inventory','research-labs/sleep-review','research-labs/signal-audit','research-labs/event-review','research-labs/state-replay','research-labs/continuity-review','research-labs/vascular-review','research-labs/oncology-review','research-labs/pediatric-review','research-labs/longitudinal-review','research-labs/foundation-validation','research-labs/atlas-alignment','research-labs/circuit-diffusion','research-labs/masked-residual','research-labs/sleep-transitions','research-labs/connectome-contrasts','research-labs/chb-enrichment'];
            }""")
            # The laboratory index must not download any study's evidence data.
            requested = []
            page.on("request", lambda request: requested.append(request.url))
            page.goto("about:blank")
            page.goto(origin + "app/#research-labs")
            page.get_by_role("heading", name="Neuroscience laboratories").wait_for()
            assert requested and not [url for url in requested if "-evidence.mjs" in url]
            # A slow study shows a loading state, and leaving it early must not overwrite the next page.
            held = []
            page.route("**/views/cross-task.mjs", lambda route: held.append(route))
            page.evaluate("location.hash = 'research-labs/cross-task'")
            page.get_by_role("status").filter(has_text="Loading Research laboratories").wait_for()
            page.evaluate("location.hash = 'settings'")
            page.locator("#main h1", has_text="Settings").wait_for()
            page.unroute("**/views/cross-task.mjs")
            for route in held:
                route.continue_()
            page.wait_for_timeout(500)
            assert "Settings" in page.locator("#main h1").inner_text()
            page.goto(origin + "app/#lab")
            page.locator("#main h1").wait_for()
            page.locator(".skip").focus()
            page.keyboard.press("Enter")
            assert page.url.endswith("#lab") and page.evaluate("document.activeElement.id") == "main"
            labels = page.locator("#nav .group").all_text_contents()
            assert len(labels) == len(set(labels))
            for route in routes:
                page.evaluate("""async route => {
                  history.replaceState(null, '', '#'+route);
                  const {render} = await import('./js/main.mjs');
                  await render();
                }""", route)
                text = page.locator("#main").inner_text()
                assert text.strip() and "This view failed to load" not in text, (route, text[:120])
                if route in ('library/notebook','library/monitor','library/exchange','research-labs/human-eeg','research-labs/brainvision','research-labs/physionet','research-labs/motor-imagery','research-labs/eeg-transfer','research-labs/connectome','research-labs/sleep-validation',
                 'research-labs/graz-b','research-labs/cross-task',
                 'research-labs/cue-sensitivity','research-labs/sleep-sensitivity',
                 'research-labs/neonatal-agreement','research-labs/aneurysm-review','research-labs/ivygap-agreement','research-labs/dallas-forecast','research-labs/camri-validation','research-labs/cork-continuity','research-labs/session-review','research-labs/mri-review','research-labs/paired-followup','research-labs/reproduce','research-labs/imagery-calibration',
                 'research-labs/epi-phantom','research-labs/sleep-stage-mix','research-labs/sleep-review-budget','research-labs/routing-native','research-labs/sleep-routing',
                 'research-labs/study-inventory','research-labs/sleep-review','research-labs/signal-audit','research-labs/event-review','research-labs/state-replay','research-labs/continuity-review','research-labs/vascular-review','research-labs/oncology-review','research-labs/pediatric-review','research-labs/longitudinal-review','research-labs/foundation-validation','research-labs/atlas-alignment','research-labs/circuit-diffusion'):
                    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
                if route in ("research-labs/motor-imagery", "research-labs/physionet"):
                    prefix = "#mi-" if route.endswith("motor-imagery") else "#mm-"
                    assert page.locator(prefix+"folder").is_visible()
                    assert page.locator(prefix+"release").is_disabled()
                    page.set_input_files(prefix+"files",dict(name="SHA256SUMS.txt",mimeType="text/plain",buffer=b"test"))
                    assert "Missing" in page.locator(prefix+"status").inner_text()
                    assert page.locator(prefix+"run").is_disabled()
                    page.locator(prefix+"release").press("Enter")
                    assert page.locator(prefix+"files:focus").count() == 1
                if route == "research-labs/motor-imagery":
                    result = page.locator("#mi-counts")
                    assert "322" in result.inner_text() and "260" in result.inner_text()
                    assert "69–879" not in result.inner_text()
                    result.locator(".mi-resampling summary").press("Enter")
                    assert "36.63%" in result.inner_text()
                    result.locator(".mi-resampling summary").press("Space")
                    assert "36.63%" not in result.inner_text()
                    result.locator(".mi-stability summary").press("Enter")
                    assert "43 / 100" in result.inner_text() and "95 / 100" in result.inner_text()
                    result.locator(".mi-bounds summary").press("Enter")
                    assert "69–879" in result.inner_text()
                    page.select_option("#mi-comparison","post")
                    assert "76.27%" in result.inner_text() and "57.01%" in result.inner_text()
                    assert page.locator("#mi-pairs-export").is_disabled()
                    page.locator("#mi-jump").press("Enter")
                    assert page.locator("#mi-files:focus").count() == 1
                    page.locator("#mi-back").press("Enter")
                    assert page.locator("#mi-comparison:focus").count() == 1
                    page.select_option("#mi-comparison","personalization")
                    assert "641 trials" in result.inner_text()
                    page.locator("#mi-comparison").press("Home")
                    assert "322" in result.inner_text() and "260" in result.inner_text()
                    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
                if route == "research-labs/eeg-transfer":
                    pairs = page.locator("#tp-results")
                    assert "394" in pairs.inner_text() and "270" in pairs.inner_text()
                    button = page.locator("#tp-other")
                    button.press("Space")
                    assert button.evaluate("(b) => b === document.activeElement")
                    assert "294" in pairs.inner_text() and "261" in pairs.inner_text()
                    page.locator("#tp-pair").press("End")
                    assert "322" in pairs.inner_text()
                    button.press("Enter")
                    assert "610" in pairs.inner_text()
                    pairs.locator("summary").press("Enter")
                    assert "9.45 pp" in pairs.inner_text()
                    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
                if route == "research-labs/foundation-validation":
                    assert "97.15%" in text and "56.02%" in text
                    page.locator("#fm-window").press("End")
                    assert "97.29%" in page.locator("#fm-recovery").inner_text()
                    page.keyboard.press("Tab")
                    assert page.locator("#fm-recovery .table-wrap:focus").count() == 1
                    status = page.locator("#dreyer-status")
                    assert "19,312" in status.inner_text() and "67.70%" in status.inner_text()
                    page.locator("#dreyer-scope").press("End")
                    assert "12,832" in status.inner_text() and "68.02%" in status.inner_text()
                    page.locator("#dreyer-weight").press("End")
                    assert "68.07%" in status.inner_text()
                    page.keyboard.press("Tab")
                    assert page.locator("#dreyer-table .table-wrap:focus").count() == 1
                    assert "67.86%" in page.locator("#dreyer-transfer-status").inner_text()
                    page.locator("#dreyer-direction").press("End")
                    assert "67.94%" in page.locator("#dreyer-transfer-status").inner_text()
                    page.keyboard.press("Tab")
                    assert page.locator("#dreyer-transfer .table-wrap:focus").count() == 1
                    page.locator("#fm-task").press("End")
                    assert "408,916" in page.locator("#fm-comparison").inner_text()
                    page.select_option("#fm-task", "dreyer")
                    assert "No local EEG scores" in page.locator("#fm-comparison").inner_text()
                    assert page.locator("#fm-comparison table").count() == 0
                    page.locator("#fm-device").press("End")
                    page.locator("#fm-count").fill("0")
                    page.locator("#fm-count").press("Enter")
                    assert "whole number" in page.locator("#fm-grid").inner_text()
                    assert page.locator("#fm-count:focus").count() == 1
                    page.locator("#fm-count").fill("40")
                    page.locator("#fm-count").press("Enter")
                    assert "320 patches" in page.locator("#fm-grid").inner_text()
                    assert "CIFTI" in page.locator("#fm-grid").inner_text()
                    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
                if route == "research-labs/circuit-diffusion":
                    page.locator("#diffusion-source option").first.wait_for(state="attached")
                    assert page.locator("#diffusion-source option").count() == 68
                    assert page.locator("#diffusion-time [data-time]").count() == 5
                if route == "research-labs/atlas-alignment":
                    for name, n in (("desikan",34), ("destrieux",74)):
                        page.select_option("#align-atlas",name)
                        assert page.locator("#align-omit option").count() == n
                        page.locator("#align-duration").press("Home")
                        page.locator("#align-controls").press("Home")
                        summary = page.locator("#align-center-summary")
                        assert ("0.3516" if n == 34 else "0.3241") in summary.inner_text()
                        page.locator("#align-duration").press("End")
                        page.locator("#align-controls").press("End")
                        assert ("0.3351" if n == 34 else "0.2702") in summary.inner_text()
                        page.keyboard.press("Tab")
                        assert page.locator("#align-centers .table-wrap:focus").count() == 1
                        panel = page.locator("details:has(#align-center-matrix) summary")
                        panel.press("Enter")
                        assert page.locator("#align-center-matrix td").count() == 20
                        assert page.locator("#align-center-matrix").is_visible()
                        panel.press("Enter")
                        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
                        page.locator("#align-transform").press("End")
                        expected = "0.4037" if name == "desikan" else "0.3693"
                        page.locator("#align-blocks").get_by_text(expected, exact=True).wait_for()
                        assert page.locator("#align-block-export").is_enabled()
                        assert ("0.5139" if name == "desikan" else "0.5020") in page.locator("#align-mirror").inner_text()
                        page.select_option("#align-mode","adjusted")
                        page.select_option("#align-class","2")
                        assert int(page.locator("#align-edge").get_attribute("max")) == n
                        page.locator("#align-edge").press("End")
                        assert f"Connection {n} of {n}" in page.locator("#align-selected").inner_text()
                        page.click("#align-run")
                        page.locator("#align-status").get_by_text("Verified group maps",exact=False).wait_for()
                        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
                if route == "research-labs/cue-sensitivity":
                    assert "28.12%" in page.locator("#sens-tie").inner_text()
                    assert "+381" in text and "21.81%" in text
                    impact = page.locator("#sens-impact")
                    assert "Only separate class counts" in impact.inner_text()
                    page.select_option("#sens-group", "graz")
                    assert "Measured on the same trials" in impact.inner_text()
                    assert "394" in impact.inner_text() and "270" in impact.inner_text()
                    page.locator("#sens-b").focus()
                    page.keyboard.press("Tab")
                    assert impact.locator('.table-wrap:focus').count() == 1
                    page.select_option("#sens-group", "source")
                    page.select_option("#sens-a", "pre")
                    assert "narrow by 263 trials" in impact.inner_text()
                    page.select_option("#sens-b", "post")
                    assert "322" in impact.inner_text() and "260" in impact.inner_text()
                    assert "Measured on the same trials" in impact.inner_text()
                    page.select_option("#sens-group", "cho")
                    assert "Measured on the same trials" not in impact.inner_text()
                    page.locator("#sens-share").press("Home")
                    assert "-3.05 pp" in page.locator("#sens-scenario").inner_text()
                    page.click("#sens-reset")
                    assert "+3.95 pp" in page.locator("#sens-scenario").inner_text()
                if route == "research-labs/sleep-sensitivity":
                    assert "43.18%" in page.locator("#sens-tie").inner_text()
                    assert "+7,259" in text and "7,992" in text
                    assert "+2,768" in page.locator("#sens-wake").inner_text()
                    forest = page.locator("#sens-forest-status")
                    assert "17,524" in forest.inner_text() and "10,265" in forest.inner_text()
                    assert "-0.28 [-0.71, +0.15]" in page.locator("#sens-forest-report").inner_text()
                    assert "7,992–62,669" in page.locator("#sens-forest-report").inner_text()
                    page.select_option("#sens-forest-scope", "sleepContext")
                    assert "13,518" in forest.inner_text() and "9,027" in forest.inner_text()
                    page.locator("#sens-forest-scope").press("End")
                    assert "4,006" in forest.inner_text() and "1,238" in forest.inner_text()
                    page.locator("#sens-forest-pair").press("End")
                    assert "Forest gain minus linear gain" not in page.locator("#sens-forest-report").inner_text()
                    assert "21,338" in forest.inner_text() and "6,867" in forest.inner_text()
                    page.keyboard.press("Tab")
                    assert page.locator("#sens-forest-report .table-wrap:focus").count() == 1
                    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
                    linear = page.locator("#sens-linear-status")
                    assert "17,752" in linear.inner_text() and "9,177" in linear.inner_text()
                    report = page.locator("#sens-linear-report")
                    assert "+6.76 [+4.78, +8.82]" in report.inner_text()
                    page.select_option("#sens-linear-scope","sleepContext")
                    assert "-1.02 [-2.43, +0.51]" in report.inner_text()
                    page.locator("#sens-linear-scope").press("End")
                    assert "+0.74 [+0.16, +1.38]" in report.inner_text()
                    assert "3,050" in linear.inner_text()
                    page.locator("#sens-linear-pair").press("End")
                    assert "205,755" in linear.inner_text()
                    assert "Recall change within reference stages" not in report.inner_text()
                    page.keyboard.press("Tab")
                    assert page.locator("#sens-linear-report .table-wrap:focus").count() == 1
                    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
                    assert page.locator("#sens-pairs-clear").is_disabled()
                    page.set_input_files("#sens-pairs-file",dict(name="test.json",mimeType="application/json",buffer=b'{}'))
                    page.locator("#sens-pairs-status").get_by_text("Report rejected",exact=False).wait_for()
                    page.locator("#sens-pairs-clear").press("Enter")
                    assert page.locator("#sens-pairs-file:focus").count() == 1
                    page.select_option("#sens-group","sleepContext")
                    assert "33.17%" in page.locator("#sens-tie").inner_text()
                    page.select_option("#sens-target","wake")
                    page.locator("#sens-share").press("ArrowRight")
                    assert "21.0%" in page.locator("#sens-value").inner_text()
                if route == "research-labs/connectome":
                    page.select_option("#center-weights","people")
                    assert "-18.60%" in page.locator("#center-review").inner_text()
                if route == "research-labs/sleep-validation":
                    results = page.locator("#telemetry-results")
                    primary = results.inner_text()
                    assert "22 people" in primary
                    page.locator("#telemetry-window").press("End")
                    assert "reference labels" in results.inner_text()
                    page.keyboard.press("Tab")
                    assert results.locator(".table-wrap:focus").count() == 1
                    page.locator("#telemetry-window").press("Home")
                    assert results.inner_text() == primary
                    page.locator("#telemetry-design summary").press("Space")
                    assert "45,446" in page.locator("#telemetry-design").inner_text()
                    page.keyboard.press("Enter")
                    assert not page.locator("#telemetry-design").evaluate("el=>el.open")
                if route == "research-labs/study-inventory":
                    assert "100 fits" in page.locator("#encoder-evidence").text_content()
                    page.locator("#encoder-joint summary").press("Enter")
                    assert page.locator("#encoder-joint tbody tr").count() == 6
                    page.keyboard.press("Tab")
                    assert page.locator("#encoder-joint .table-wrap:focus").count() == 1
                    page.keyboard.press("Shift+Tab")
                    page.keyboard.press("Space")
                    assert not page.locator("#encoder-joint").evaluate("el=>el.open")
                    page.locator("#rebuild-coverage summary").press("Enter")
                    assert "91–96 of 100" in page.locator("#rebuild-coverage").inner_text()
                    page.locator("#rebuild-coverage summary").press("Space")
                    assert page.locator("#encoder-save").is_disabled()
                    page.set_input_files("#encoder-file",dict(name="bad.json",mimeType="application/json",buffer=b'{}'))
                    page.locator("#encoder-check").get_by_text("Evaluation rejected",exact=False).wait_for()
                    assert page.locator("#encoder-save").is_disabled()
            assert not errors, errors
            print(width, len(routes), "routes checked")
            page.close()
    finally:
        browser.close()
        server.shutdown()
