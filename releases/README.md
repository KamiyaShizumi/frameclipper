# 版本记录

每个源码版使用四段版本号 `MAJOR.MINOR.PATCH.BUILD`。Git 标签使用 `vMAJOR.MINOR.PATCH.BUILD`，GitHub Release 标题和版本记录目录使用四段版本号。发布附件随 GitHub Release 提供，Git 保存源码、版本说明和验收摘要。

开发期 Release 对应已经验证的源码快照。Windows 解包开发版和原始验收记录保存在本机构建目录，位置及复现步骤见[构建说明](../docs/BUILD.md)。正式公开分发需完成[工程规范](../docs/SPEC.md#1-平台分发许可及本地化)中的安装、卸载及分发合规验收。

| 版本 | 说明 |
| --- | --- |
| [0.0.0.011](0.0.0.011/README.md) | 首个私有源码预发布，Windows 10 x64 桌面构建已验收 |

早期本地开发包及性能实测见[工程交接](../docs/HANDOFF.md)。
