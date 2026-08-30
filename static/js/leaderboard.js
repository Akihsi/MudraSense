async function loadLeaderboard() {
    let res = await fetch("/api/leaderboard");
    let data = await res.json();

    let div = document.getElementById("scores");
    div.innerHTML = "";

    data.forEach((p, i) => {
        div.innerHTML += `
            <div class="leader-item">
                <b>${i+1}. ${p.user}</b>
                <span>${p.score}</span>
            </div>
        `;
    });
}

loadLeaderboard();

async function uploadReel() {
    let file = document.getElementById("reelUpload").files[0];
    let user = document.getElementById("username").value;

    let form = new FormData();
    form.append("username", user);
    form.append("file", file);

    let res = await fetch("/api/leaderboard/upload", {
        method: "POST",
        body: form
    });

    let data = await res.json();
    alert("Your score: " + data.score);
}
