---
title: MediaCMS 部署与 LMS 集成
description: MediaCMS 视频平台 fork 的本地化实践：Docker 部署、中文界面、arm64 HLS 修复，以及面向 Moodle 5 的 LTI 双插件套件。
publishedAt: 2026-11-12
status: completed
category: 教育培训
tech: [MediaCMS, Python, Django, Docker, Moodle]
modules:
  - name: 本地化部署
    description: 让 MediaCMS 在本地容器环境稳定可用。
    features:
      - web 端口调整到 8082，避开本地 8080 冲突
      - arm64 环境从源码编译 bento4，修复 HLS 转封装不可用
      - 上游 9.2.x 版本基线
  - name: 中文化
    description: 站点与管理界面的中文翻译。
    features:
      - 站点与管理界面新增中文翻译
      - 修正 i18n 测试流程中身份提供方选择器干扰
  - name: 平台加固
    description: 对上游平台做安全与稳健性修复。
    features:
      - 路由、权限与上传校验加固
  - name: Moodle LTI 插件套件
    description: 面向 Moodle 的 MediaCMS 集成插件，含 filter 与 TinyMCE 编辑器双插件。
    features:
      - filter_mediacms：LTI 1.3 认证、MediaCMS URL 自动转嵌入播放器、双插件共享核心设置
      - tiny_mediacms：TinyMCE 编辑器按钮、LTI Deep Linking 浏览视频库、嵌入尺寸与起始时间配置
      - 声明硬依赖与构建脚本，产出独立安装包，Moodle 5 实测
roles:
  - name: 自建站管理员
    scope: 部署 MediaCMS、配置 LTI 凭据与插件
  - name: 教师与学员
    scope: 在 Moodle 课程中通过编辑器插入并观看视频
workflow:
  - label: 部署平台
    status: Docker 起服务并完成中文化与加固
  - label: 配置 LTI
    status: 在 MediaCMS 与 Moodle 侧配置 LTI 1.3 凭据
  - label: 安装插件
    status: 先装 filter 再装 tiny（硬依赖顺序）
  - label: 课程嵌入
    status: 编辑器内浏览视频库并插入播放器
integrations: [Docker, Django, Celery, bento4/ffmpeg, Moodle 5, LTI 1.3]
cover: /images/projects/mediacms.svg
sourceVisibility: public
repoUrl: https://github.com/vo520/mediacms
---

## 项目背景

需要一套可自托管的视频平台接入教学场景：视频由 MediaCMS 统一管理，课程页面在 Moodle 里通过 LTI 免登录嵌入播放。上游 MediaCMS 基于 9.2.x，在 arm64 容器和中文环境下都有坑，所以顺序是「先修平台，再谈集成」——平台本身不稳，插件做得再好也没用。

## 我做了什么

两个阶段：先把 MediaCMS 在 Docker 环境跑通并本地化，再实现面向 Moodle 5 的 LTI 双插件套件。角色是自建站管理员配置 LTI 凭据与插件，教师学员在课程里插入并观看视频。

## 部署：arm64 上的 HLS 坑

Docker 环境里 web 端口调整到 8082，避开本地 8080 的冲突。真正的硬骨头是 arm64：HLS 转封装依赖的 bento4 没有可用的预编译包，只能从源码编译，编译完转封装链路才真正可用。这类问题在 x86 机器上完全不会出现，属于「换个 CPU 架构就暴露」的环境差异。

## 平台本地化与加固

新增站点与管理界面的中文翻译。顺手修了 i18n 测试流程中身份提供方选择器的干扰——测试里选错身份提供方会让本地化验证结果不可信。同时对路由、权限与上传校验做了加固，自托管平台暴露在内网，这些边界不能只依赖上游默认值。

## LTI 双插件：为什么要拆成两个

- `filter_mediacms`：负责 LTI 1.3 认证，把 MediaCMS URL 自动转成嵌入播放器，并提供两个插件共享的核心设置。
- `tiny_mediacms`：在 TinyMCE 编辑器里加按钮，通过 LTI Deep Linking 浏览视频库，可配置嵌入尺寸与起始时间。

拆成两个是因为职责不同：filter 管「渲染时怎么嵌入」，tiny 管「编辑时怎么选视频」。tiny 声明对 filter 的硬依赖，保证两者成套安装；安装顺序固定为先 filter 后 tiny。两个插件都带构建脚本，产出独立安装包，在 Moodle 5 实测通过。

## 交付与边界

平台修复与插件源码发布在公开仓库，插件含构建脚本与安装说明。部署配置不含任何凭据与线上地址。
