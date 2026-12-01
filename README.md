# Who's Most Likely To

A party game for 3–12 friends, played in the browser on everyone's phones. Everyone gets the same
"who is most likely to…" question, except one secret imposter who got a slightly different one.
Pick, explain your pick, vote, and try to catch the imposter.

## How it runs
- Static site (HTML/JS, no build step). The player who taps **Host** runs the game in their browser;
  everyone else connects to that phone peer-to-peer using [PeerJS](https://peerjs.com).
- The host's game is saved after every move, so if Safari reloads, **Resume hosting** brings the room back
  and players reconnect on their own.

## Run locally
```bash
python3 -m http.server 8643
```
Open http://localhost:8643. Add `?local=1` to play across tabs of one browser without the internet (development only).

## Files
- `app.js`: networking, game engine (host), input
- `ui.js`: every screen, icons, illustrated avatars, logo
- `style.css`: the look (tones per screen, type, motion)
- `prompts.js`: question packs
- `sound.js`: sound effects (plays `sfx/*.mp3` if present, otherwise generated)
- `validate.js`: checks on data from other phones; `tests/` runs with `node`
- `share.js`: end-of-game share card and confetti
