// Evaluate page: sends labelled test images to the model in batches, then asks
// the server to score the collected predictions.
(function () {
    const BATCH = 50;
    const IMAGE_EXT = /\.(jpe?g|png|bmp|webp)$/i;

    const danceSelect = document.getElementById("evalDance");
    const confInput = document.getElementById("evalConf");
    const folderInput = document.getElementById("evalFolder");
    const runBtn = document.getElementById("evalRun");
    const summary = document.getElementById("evalSummary");
    const progressWrap = document.getElementById("evalProgressWrap");
    const progressBar = document.getElementById("evalProgress");
    const statusText = document.getElementById("evalStatus");
    const message = document.getElementById("evalMessage");
    const results = document.getElementById("evalResults");

    let tests = [];   // [{file, label}]

    // ---------- helpers ----------
    const pct0 = v => (v == null ? "n/a" : pct(v, 1) + "%");
    const num = (v, d = 2) => (v == null ? "n/a" : v.toFixed(d));

    function download(name, text) {
        const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
        const a = Object.assign(document.createElement("a"), { href: url, download: name });
        a.click();
        URL.revokeObjectURL(url);
    }

    function csv(rows) {
        return rows.map(r => r.map(c => {
            const t = c == null ? "" : String(c);
            return /[",\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
        }).join(",")).join("\n");
    }

    function refreshRunButton() {
        runBtn.disabled = !(tests.length && danceSelect.value);
    }

    // ---------- choosing the folder ----------
    folderInput.addEventListener("change", () => {
        tests = [];
        let ignored = 0;
        for (const file of folderInput.files) {
            const parts = (file.webkitRelativePath || "").split("/");
            if (!IMAGE_EXT.test(file.name)) { ignored++; continue; }
            if (parts.length < 3) { ignored++; continue; }   // not inside a class sub-folder
            tests.push({ file, label: parts[parts.length - 2] });
        }
        const classes = new Set(tests.map(t => t.label));
        summary.textContent = tests.length
            ? `${tests.length} images in ${classes.size} mudra folders` + (ignored ? ` (${ignored} other files ignored)` : "")
            : "No images found inside class sub-folders. Choose the folder that contains one sub-folder per mudra.";
        refreshRunButton();
    });
    danceSelect.addEventListener("change", refreshRunButton);

    // ---------- running ----------
    function setProgress(done, total, text) {
        progressWrap.classList.remove("d-none");
        progressBar.style.width = (total ? (done / total) * 100 : 0) + "%";
        statusText.textContent = text;
    }

    runBtn.addEventListener("click", async () => {
        message.innerHTML = "";
        results.innerHTML = "";
        runBtn.disabled = true;
        const conf = parseFloat(confInput.value);

        const records = [];
        let skipped = 0;
        for (let i = 0; i < tests.length; i += BATCH) {
            const batch = tests.slice(i, i + BATCH);
            setProgress(i, tests.length, `Running the model: ${i} of ${tests.length} images`);

            const form = new FormData();
            form.append("dance", danceSelect.value);
            if (!Number.isNaN(conf)) form.append("conf", conf);
            batch.forEach(t => { form.append("files", t.file, t.file.name); form.append("labels", t.label); });

            const { ok, data } = await callApi("/api/evaluate/predict", { method: "POST", body: form });
            if (!ok) {
                message.innerHTML = errorBox(data.error);
                progressWrap.classList.add("d-none");
                refreshRunButton();
                return;
            }
            records.push(...data.results);
            skipped += data.skipped;
        }

        setProgress(tests.length, tests.length, "Scoring...");
        const scored = await postJson("/api/evaluate/score", { dance: danceSelect.value, records });
        progressWrap.classList.add("d-none");
        refreshRunButton();
        if (!scored.ok) {
            message.innerHTML = errorBox(scored.data.error);
            return;
        }
        render(scored.data, skipped);
    });

    // ---------- showing the results ----------
    function statCard(label, value, note, accent) {
        return `<div class="col-6 col-lg-3"><div class="card stat-card h-100 p-4${accent ? " stat-accent" : ""}">
            <div class="stat-label">${label}</div>
            <div class="stat-value">${value}</div>
            <div class="stat-note">${note}</div></div></div>`;
    }

    function calibrationSection(r) {
        const bins = r.calibration;
        const detected = bins.reduce((n, b) => n + b.count, 0);
        let verdict = "";
        if (detected) {
            const claimed = bins.reduce((n, b) => n + b.count * b.mean_confidence, 0) / detected;
            const actual = bins.reduce((n, b) => n + b.count * b.accuracy, 0) / detected;
            const gap = claimed - actual;
            if (gap > 0.05) verdict = `The model is over-confident: on average it claims ${pct(claimed, 0)}% but is right ${pct(actual, 0)}% of the time on detected images.`;
            else if (gap < -0.05) verdict = `The model is under-confident: it claims ${pct(claimed, 0)}% on average but is right ${pct(actual, 0)}% of the time.`;
            else verdict = `Confidence is roughly honest: it claims ${pct(claimed, 0)}% on average and is right ${pct(actual, 0)}% of the time.`;
            const right = r.mean_confidence_correct, wrong = r.mean_confidence_wrong;
            if (right != null && wrong != null) {
                verdict += right - wrong >= 0.1
                    ? " Confidence is clearly higher when the model is right, so a low score is a useful warning."
                    : " Confidence is similar when right and wrong, so it is a weak warning sign.";
            }
        }
        const rows = bins.map(b => `
            <div class="cal-row">
                <div class="cal-label">${pct(b.low, 0)}–${pct(b.high, 0)}%</div>
                <div class="cal-track" title="Right ${pct(b.accuracy, 0)}% of the time; the model claimed ${pct(b.mean_confidence, 0)}%">
                    <div class="cal-fill" style="width:${pct(b.accuracy, 1)}%"></div>
                    <div class="cal-mark" style="left:${pct(b.mean_confidence, 1)}%"></div>
                </div>
                <div class="cal-value">${pct(b.accuracy, 0)}% <span class="text-body-secondary">of ${b.count}</span></div>
            </div>`).join("");
        return `<div class="card p-4 h-100">
            <h2 class="section-title">Can you trust the confidence score?</h2>
            <p class="small text-body-secondary mb-3">Images are grouped by the confidence the model reported. The bar is how often it was right in that group; the tick is the confidence it claimed. A tick far to the right of the bar means over-confidence.</p>
            ${rows || '<p class="text-body-secondary">Nothing was detected, so there is nothing to compare.</p>'}
            <p class="mb-0 mt-3">${esc(verdict)}</p>
            ${r.expected_calibration_error != null ? `<p class="small text-body-secondary mb-0 mt-2">Calibration error: ${pct(r.expected_calibration_error, 1)} points (0 is perfect).</p>` : ""}
        </div>`;
    }

    function classTable(r) {
        const rows = r.classes.filter(c => c.support > 0);
        const sorters = {
            label: (a, b) => a.label.localeCompare(b.label),
            support: (a, b) => b.support - a.support,
            recall: (a, b) => (a.recall ?? -1) - (b.recall ?? -1),
            precision: (a, b) => (a.precision ?? -1) - (b.precision ?? -1),
            f1: (a, b) => (a.f1 ?? -1) - (b.f1 ?? -1),
        };
        const wrap = document.createElement("div");
        wrap.className = "card p-4";
        wrap.innerHTML = `<div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                <h2 class="section-title mb-0">Accuracy per mudra</h2>
                <button class="btn btn-outline-secondary btn-sm" data-act="csv-classes"><i class="bi bi-download me-1"></i>CSV</button>
            </div>
            <p class="small text-body-secondary">Recall: of the images of this mudra, how many were recognised. Precision: when the model says this mudra, how often it is right. Click a heading to sort.</p>
            <div class="table-wrap"><table class="table align-middle mb-0"><thead><tr>
                <th data-sort="label">Mudra</th><th data-sort="support" class="text-end">Images</th>
                <th data-sort="recall">Recall</th><th data-sort="precision" class="text-end">Precision</th><th data-sort="f1" class="text-end">F1</th>
            </tr></thead><tbody></tbody></table></div>`;
        const body = wrap.querySelector("tbody");
        let key = "recall";
        const draw = () => {
            body.innerHTML = [...rows].sort(sorters[key]).map(c => `<tr>
                <td class="fw-semibold">${esc(c.label)}</td>
                <td class="text-end">${c.support}</td>
                <td><div class="mini-bar"><div style="width:${pct(c.recall ?? 0, 0)}%"></div><span>${pct0(c.recall)}</span></div></td>
                <td class="text-end">${pct0(c.precision)}</td><td class="text-end">${num(c.f1)}</td></tr>`).join("");
        };
        wrap.querySelectorAll("th[data-sort]").forEach(th => th.addEventListener("click", () => { key = th.dataset.sort; draw(); }));
        wrap.querySelector('[data-act="csv-classes"]').addEventListener("click", () =>
            download("accuracy_per_mudra.csv", csv([["mudra", "images", "predicted", "correct", "precision", "recall", "f1"]]
                .concat(r.classes.map(c => [c.label, c.support, c.predicted, c.correct, c.precision, c.recall, c.f1])))));
        draw();
        return wrap;
    }

    function render(r, skipped) {
        const notes = [];
        if (skipped) notes.push(`${skipped} files could not be read as images and were skipped.`);
        if (r.unknown_labels.length) notes.push(`These folders match no class of this model, so every image in them counts as wrong: <strong>${r.unknown_labels.map(esc).join(", ")}</strong>. Check the spelling against the model's classes.`);
        if (r.classes_without_images.length) notes.push(`${r.classes_without_images.length} classes of this model have no test images: ${r.classes_without_images.map(esc).join(", ")}.`);
        message.innerHTML = notes.map(n => `<div class="alert alert-warning">${n}</div>`).join("");

        if (!r.total) { results.innerHTML = ""; return; }

        const ci = r.accuracy_ci;
        results.innerHTML = `
            <div class="row g-3 mb-4">
                ${statCard("Accuracy", pct0(r.accuracy), `${r.correct} of ${r.total} images · 95% range ${pct0(ci[0])}–${pct0(ci[1])}`, true)}
                ${statCard("Macro F1", num(r.macro_f1), "Average over the mudras tested, each counting equally")}
                ${statCard("Nothing detected", String(r.no_detection), `${pct0(r.no_detection / r.total)} of images. When it did answer, it was right ${pct0(r.accuracy_on_detected)}`)}
                ${statCard("Confidence right vs wrong", `${pct(r.mean_confidence_correct ?? 0, 0)}% / ${pct(r.mean_confidence_wrong ?? 0, 0)}%`, "Average confidence when correct, and when wrong")}
            </div>
            <div class="row g-4 mb-4">
                <div class="col-lg-7" id="calCol">${calibrationSection(r)}</div>
                <div class="col-lg-5"><div class="card p-4 h-100">
                    <h2 class="section-title">Most common mix-ups</h2>
                    ${r.top_confusions.length ? `<ul class="mixups">${r.top_confusions.map(c =>
                        `<li><span>${esc(c.true)}</span><i class="bi bi-arrow-right"></i><span>${esc(c.pred)}</span><b>${c.count}×</b></li>`).join("")}</ul>
                        <button class="btn btn-outline-secondary btn-sm mt-3" data-act="csv-matrix"><i class="bi bi-download me-1"></i>Full confusion matrix (CSV)</button>`
                        : '<p class="text-body-secondary mb-0">No mistakes. Nothing to show.</p>'}
                </div></div>
            </div>
            <div id="classCol" class="mb-4"></div>
            ${r.errors.length ? `<div class="card p-4"><h2 class="section-title">Wrong answers (most confident first)</h2>
                <div class="table-wrap"><table class="table align-middle mb-0"><thead><tr><th>Image</th><th>True mudra</th><th>Model said</th><th class="text-end">Confidence</th></tr></thead><tbody>
                ${r.errors.map(e => `<tr><td class="text-body-secondary">${esc(e.file)}</td><td>${esc(e.true)}</td><td>${e.pred ? esc(e.pred) : '<span class="text-body-secondary">nothing detected</span>'}</td><td class="text-end">${e.confidence != null ? pct(e.confidence, 0) + "%" : ""}</td></tr>`).join("")}
                </tbody></table></div></div>` : ""}`;

        results.querySelector("#classCol").appendChild(classTable(r));
        const matrixBtn = results.querySelector('[data-act="csv-matrix"]');
        if (matrixBtn) matrixBtn.addEventListener("click", () =>
            download("confusion_matrix.csv", csv([["true \\ predicted"].concat(r.confusion.columns)]
                .concat(r.confusion.labels.map((l, i) => [l].concat(r.confusion.matrix[i]))))));
        results.scrollIntoView({ behavior: "smooth", block: "start" });
    }
})();
