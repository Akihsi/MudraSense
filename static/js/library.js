async function loadLibrary() {
    let res = await fetch("/api/library");
    let data = await res.json();

    let div = document.getElementById("libraryContainer");
    div.innerHTML = "";

    data.forEach(m => {
        let mudraName = m.Mudra;     // FIXED
        let meaning = m.Meaning;     // FIXED

        div.innerHTML += `
            <div class="mudra-card">
                <img src="/mudras/${mudraName}.jpg" onerror="this.src='/mudras/default.jpg'">
                <h3>${mudraName}</h3>
                <p>${meaning}</p>
            </div>
        `;
    });
}

loadLibrary();
