<div align="center">

# 海豹的动画课堂

老师现场出题，海豹用动画讲解。第一组分镜准备好，3D 教室里的大屏就能开播。

[![GitHub](https://img.shields.io/badge/GitHub-JWM0203%2Flive--classroom-163651?style=flat-square&logo=github)](https://github.com/JWM0203/live-classroom) [![MIT](https://img.shields.io/badge/license-MIT-19775e?style=flat-square)](LICENSE) [![Node](https://img.shields.io/badge/Node.js-22.6%2B-377490?style=flat-square)](package.json) [![小红书图文介绍：给老师的AI互动课堂，开源了](https://img.shields.io/badge/小红书-项目介绍-ff2442?style=flat-square&logo=xiaohongshu&logoColor=white)](https://www.xiaohongshu.com/discovery/item/6ae806f900000000150075e5?source=webshare&xhsshare=pc_web&xsec_token=ABMMyfpiNFVbptP3eFqy6ntEkWwJA55IpQe7PoWdVUSbA=&xsec_source=pc_share)
<a href="https://gitee.com/jwm0302/live-classroom"><img src="https://img.shields.io/badge/Gitee-国内镜像-C71D23?style=flat-square&logo=gitee" alt="Gitee 国内镜像"></a>

**简体中文** · [English](README.md) · [试玩](#先播一段) · [实时生成](#现场出题)

</div>

![海豹讲解 IP 地址，一段实际生成的课堂动画](docs/media/lesson.gif)

*上图节选自“IP 地址与子网掩码”课程。* [播放带普通话原声的示例（约 5 秒）](examples/ip-address/scene-01.mp4)

## 先播一段

安装 Node.js 22.6 或更高版本，在支持 WebGL 的桌面浏览器里体验。示例可以直接回放，无需 API 密钥。

```bash
git clone https://github.com/JWM0203/live-classroom.git
cd live-classroom
npm ci
npm run demo:install
npm run dev -- --hostname 127.0.0.1
```

打开 [本机课程库](http://localhost:3000/replay)，点击“IP 地址如何标识网络设备”的播放按钮。导入命令只复制仓库附带的一个短片和中文说明。自己的课程保存在 `recordings/`，下次打开仍可点播。

| 课程库 · 按语言和关键词找课 | 课堂大屏 · 点播后实拍 |
|:---:|:---:|
| ![课程库](docs/media/library.jpg) | ![课堂播放](docs/media/playing.jpg) |

## 现场出题

比如网络实训时，老师可以问：“两台电脑接在同一台交换机上，怎样判断它们能不能直接通信？” 在 `/live` 输入问题，查看估算费用，首次确认后开始生成。规划模型把一分钟内容拆成 12 段，每段约 5 秒。缓冲就绪的片段先播，后续片段在后台生成，出片和网络速度会影响等待时间。

![输入教学主题的准备页](docs/media/create.jpg)

1. 复制 `.env.example` 为 `.env.local`，填入你自己的 `FAL_KEY`。可以选填 `GEMINI_API_KEY` 用于规划，其他可选服务见 [配置示例](.env.example)。
2. 重启服务，打开 [本机生成页](http://localhost:3000/live)。视频由 fal 调用 MiniMax H3 Max Turbo 生成，一节一分钟课会请求 12 段视频，另有规划调用。实际费用以[服务商定价](https://fal.ai/models/minimax/h3-max-turbo/text-to-video)为准。
3. 生成时默认把片段下载到本机再供浏览器播放。归档成功的片段可从课程库重播；下载失败时，当前播放会尝试服务商地址。

## 教室设置

| 想做什么 | 设置 |
|---|---|
| 在公用电脑上只开放回放 | `CLASSROOM_DISABLE_LIVE=1`，重启服务 |
| 切换界面或配音语言 | 设置面板可切换中英文界面。英文课程旁白用 `CLASSROOM_LANGUAGE=en`，重启生效 |
| 保留课程或排查下载慢 | 默认 `SAVE_RECORDINGS=1`。片段下载支持 `HTTPS_PROXY`、`HTTP_PROXY` 和 `NO_PROXY` |
| 在 Windows 启动 | 先复制环境配置，可让密钥留空。双击 `start-classroom.bat`，或用 `start-classroom.bat check` 检查环境 |

### 部署与开发

服务需要一个常驻 Node.js 进程和可写磁盘。会话存在内存里，重启会结束当前会话。付费入口适合本机使用，如需共享，先设置访问控制。主题、分镜和旁白在生成时会发送给相应服务商，示例回放只读取本机文件。

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run verify
```

`verify` 用空密钥启动生产构建，检查页面和付费请求拦截。海豹形象、旁白、分镜提示词在 [课堂配置](src/lib/classroom-config.ts)，片段下载与归档在 [clip-store](src/server/clip-store.ts)。

## 致谢与许可

本项目基于 [internetphysics/live-classroom](https://github.com/internetphysics/live-classroom)。上游实现了流式分镜生成和 3D 课堂播放。本分支加入海豹教师、中文课程与界面、独立回放入口、费用确认和本地片段供片，保留上游版权声明，沿用 [MIT 许可证](LICENSE)。
