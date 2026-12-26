---
name: gravilog-release
description: 同步 Gravilog 源码到 luxinglong/gravilog，构建并发布 macOS ARM64、Windows x64、Android 三端安装包，检查发布进度或续传。用于“发布 Gravilog”“三端发版”“同步 GitHub 并打包”。
---

在正式仓库根目录执行。确认 origin 是 luxinglong/gravilog，先审阅本次变更，仅暂存相关源码。若本地基线落后，在最新 main 的独立工作区合入，保留用户原目录。禁止提交密钥、密码、个人日记、构建目录或未审阅文件。

- 默认补丁号加一。运行 `node scripts/release.cjs prepare X.Y.Z "更新说明"`，暂存版本文件与说明，检查 git diff --cached --stat 并提交。
- 获得公开发布授权后运行 `bash .agents/skills/gravilog-release/scripts/release.sh publish`。仅构建用 build；续传用 finish；仅同步源码用 sync；检查进度用 status。禁止强推或覆盖已发布版本。
- 需要 Node 24、git、已认证的 gh、JDK 17 和 Android Build Tools 35。签名使用本机 Gravilog Android 目录或环境变量。不要输出密钥，不得上传签名材料或未签名 APK 到 Release。
- 只读脚本摘要。失败时只读取对应日志末 15 行，修复后从失败步骤继续。成功只回复版本、提交、三端状态和 Release 链接。草稿或 Actions 产物不算已发布。

GitHub 连接器模式（本机 gh 无网络时）：推送已核对的树至 release/vX.Y.Z。仅在该 SHA 的 release.yml 成功、来源为本仓库本人推送，且 stage 日志中唯一的 APK-V2-REQUEST 与 SHA 和运行号一致时，使用装有 cryptography 的 Python 在本机执行 `python3 scripts/apk-v2.py sign SHA RUN_ID DIGEST`。仅向以该提交为父节点的 signed/vX.Y.Z 分支添加输出的 release-signature.json。先快进 main，再创建签名分支。确认 finish.yml 验签、三端摘要和公开发布成功。只读取标记行，禁止把签名正文或密钥回显到对话。
