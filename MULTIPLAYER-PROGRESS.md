# git.gp private racing

Worktree `.work/git-gp-multiplayer` on `codex/git-gp-multiplayer` from `3d59932`. Use `git rev-parse HEAD` for the exact checkout. Original sound branch left untouched. Stop at preview.

- Before work, Vercel reported `dpl_GutWRorsZxEpzEpV3RoPYvjmVnuv` on main at `git.gp`, `www.git.gp` and `git-gp.vercel.app`. Secrets scoped to production only. Full domain comparison and captures are private in the sibling `git-gp-multiplayer-review/baseline` directory.
- Dec 25 baseline at 3d59932. Locked `npm ci`, `npm run dev` on port 43267. Passed `node tools/cover.mjs`, `inputs.mjs`, `mirror.mjs`, `room.mjs reverse`, `realtime.mjs reverse` and `DURATION=25 node tools/perf.mjs laptop portrait mirror` with GP_URL pointing to localhost. Keyboard capture 1:27.685, two reversals, 22 boosts, no rail hits. Each perf case measured 1,501 driving frames at 60 Hz with p95 16.7-16.8 ms.
- No preview yet. Next test one ephemeral Vercel Sandbox per immutable preview on an isolated WS origin. Vercel supports a protection exception for an individual preview URL. No project-wide change. Railway and Cloudflare CLI sessions expired.
