# 版本记录

每个源码版使用四段版本号 `MAJOR.MINOR.PATCH.BUILD`。Git 标签使用 `vMAJOR.MINOR.PATCH.BUILD`，GitHub Release 标题和版本记录目录使用四段版本号。发布附件随 GitHub Release 提供，Git 保存源码、版本说明和验收摘要。

开发期 Release 对应已经验证的源码快照。Windows 解包开发版和原始验收记录保存在本机构建目录，位置及复现步骤见[构建说明](../docs/BUILD.md)。正式公开分发需满足[工程规范](../SPEC.md#1-平台分发许可及本地化)的 Windows Installer、卸载及分发合规验收。
