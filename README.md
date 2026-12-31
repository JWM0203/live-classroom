<div align="center">

# Live Classroom

Give Seal a question. Watch the first scenes in a 3D classroom while the rest of the lesson renders.

[![GitHub](https://img.shields.io/badge/GitHub-JWM0203%2Flive--classroom-163651?style=flat-square&logo=github)](https://github.com/JWM0203/live-classroom) [![MIT](https://img.shields.io/badge/license-MIT-19775e?style=flat-square)](LICENSE) [![Node](https://img.shields.io/badge/Node.js-22.6%2B-377490?style=flat-square)](package.json) [![Read the project introduction on Xiaohongshu](https://img.shields.io/badge/Xiaohongshu-Project%20intro-ff2442?style=flat-square&logo=xiaohongshu&logoColor=white)](https://www.xiaohongshu.com/discovery/item/6ae806f900000000150075e5?source=webshare&xhsshare=pc_web&xsec_token=ABMMyfpiNFVbptP3eFqy6ntEkWwJA55IpQe7PoWdVUSbA=&xsec_source=pc_share)
<a href="https://gitee.com/jwm0302/live-classroom"><img src="https://img.shields.io/badge/Gitee-China%20mirror-C71D23?style=flat-square&logo=gitee" alt="Gitee mirror"></a>

**English** · [简体中文](README.zh-CN.md) · [Try the sample](#play-the-sample) · [Generate a lesson](#teach-a-new-topic)

</div>

![Seal explaining an IP address in a generated lesson clip](docs/media/lesson.gif)

*Excerpt from a lesson on IP addresses and subnet masks.* [Play the five-second clip with its original Mandarin audio](examples/ip-address/scene-01.mp4)

## Play the sample

Install Node.js 22.6 or later and use a desktop browser with WebGL. The bundled classroom excerpt plays locally without API credentials.

```bash
git clone https://github.com/JWM0203/live-classroom.git
cd live-classroom
npm ci
npm run demo:install
npm run dev -- --hostname 127.0.0.1
```

Open the [local course library](http://localhost:3000/replay) and play the card titled **IP 地址如何标识网络设备**. The import command copies one clip and its caption into `recordings/sample-ip-address/`. Use the settings panel to switch the interface to English.

| Find a lesson in the library | Watch it on the classroom screen |
|:---:|:---:|
| ![Replay library](docs/media/library.jpg) | ![A local clip playing in the classroom](docs/media/playing.jpg) |

## Teach a new topic

During a networking lab, ask “How do two computers on the same switch decide whether to talk directly?” Enter the question on `/live`, review the estimate and confirm the first generation request. The planner writes twelve five-second scenes for a one-minute lesson. Playback starts when the initial scenes are ready, while later scenes render in the background. Render and download times affect playback.

![Preparing a topic in the classroom](docs/media/create.jpg)

1. Copy `.env.example` to `.env.local` and enter your own `FAL_KEY`. Optionally add `GEMINI_API_KEY` for planning. Other planner routes and model overrides are listed in the [configuration template](.env.example).
2. Restart the server and open the [local lesson builder](http://localhost:3000/live). Each one-minute lesson requests twelve MiniMax H3 Max Turbo video clips through fal, plus planning. Check the [provider’s current pricing](https://fal.ai/models/minimax/h3-max-turbo/text-to-video) before starting.
3. By default, the server downloads each rendered clip once for local playback and later replay. If a download fails, the current session falls back to the provider URL.

## Classroom settings

| Goal | Setting |
|---|---|
| Run a replay-only station | Set `CLASSROOM_DISABLE_LIVE=1` and restart |
| Change language | Switch the interface in Settings. Set `CLASSROOM_LANGUAGE=en` and restart for English narration |
| Archive clips or configure their download path | `SAVE_RECORDINGS=1` by default. Downloads respect `HTTPS_PROXY`, `HTTP_PROXY` and `NO_PROXY` |
| Start on Windows | Copy the environment template first. Double-click `start-classroom.bat`, or run `start-classroom.bat check` for diagnostics |

### Deployment and development

Run one long-lived Node.js process with a writable disk. Sessions live in memory and end on restart. Keep the paid builder local or put it behind access control. Live generation sends lesson text and prompts to the configured providers. Sample replay reads local files.

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run verify
```

The smoke test starts the production build with a blank key and checks that paid work is blocked. See [classroom configuration](src/lib/classroom-config.ts) for the seal character sheet, narration and scene prompts, and [clip storage](src/server/clip-store.ts) for local media delivery.

## Credits and license

Based on [internetphysics/live-classroom](https://github.com/internetphysics/live-classroom), which introduced just-in-time lesson rendering and the 3D classroom. This fork adds the seal presenter, Mandarin lessons, bilingual UI, a replay library, cost confirmation and local clip delivery. The upstream copyright notice is preserved under the [MIT License](LICENSE).
