---
title: Nimmal 极简画廊
description: Next.js 摄影画廊模板的维护分支：JSON 内容配置、EdgeOne 一键部署，修复部署链路与 SEO 元数据。
publishedAt: 2026-09-01
status: completed
category: 内容创作
tech: [Next.js, TypeScript, Tailwind CSS, Docker, Nginx]
modules:
  - name: 画廊展示
    description: 面向摄影作品的极简展示模板。
    features:
      - 分类展示与相册管理
      - 响应式设计
      - 内容通过 JSON 配置（home.json 等）维护，不改代码即可换内容
  - name: SEO 元数据
    description: 让画廊页面在分享与搜索里可被正确理解。
    features:
      - OG / Twitter Card 元数据
      - JSON-LD 结构化数据
  - name: 部署形态
    description: 两种开箱即用的部署方式。
    features:
      - 腾讯云 EdgeOne Pages 一键部署按钮与模板
      - Dockerfile + nginx 自托管
      - 修复 nginx types 块导致全站 Content-Type 退化的 P0 回归
  - name: 逻辑加固
    description: 专项排查修复真实缺陷。
    features:
      - 代码逻辑排查修复多个真 bug
      - 稳健性加固
roles:
  - name: 作品展示者
    scope: 修改 JSON 配置维护画廊内容
  - name: 模板使用者
    scope: 一键部署或自托管使用模板
workflow:
  - label: 内容配置
    status: 编辑 JSON 配置替换默认内容
  - label: 本地验证
    status: 构建并检查页面与元数据
  - label: 部署
    status: EdgeOne 一键部署或 Docker 自托管
integrations: [Next.js, Tailwind CSS, EdgeOne Pages, Docker, Nginx]
cover: /images/projects/minimal-gallery.svg
demoUrl: https://minimal-gallery.edgeone.app/
screenshots:
  - src: /images/projects/minimal-gallery/home.jpg
    alt: 画廊模板首页
    title: 画廊首页
    caption: JSON 配置驱动的摄影画廊首页，精选合集与 Hero 文案。
    viewport: desktop
    width: 1440
    height: 900
sourceVisibility: private
---

## 项目背景

需要一个极简、内容可配置的摄影画廊模板：作品分类展示、相册独立管理，部署越简单越好。形态选了 Next.js 静态导出 + JSON 内容配置——作品展示者改 JSON 就能换内容，不用碰代码；模板使用者可以选择一键部署或自托管。这个项目的重点不在"做得多漂亮"，而在"交到别人手里能不能直接用"。

## 我做了什么

维护这个模板分支：内容配置化、SEO 元数据、两条部署路径，以及一轮专项逻辑排查和真实缺陷修复。

## 内容配置化解决什么问题

首页 hero、精选合集、服务与推荐语全部收敛到 `home.json` 等配置文件。模板的价值在于复用，而复用的前提是"换内容不换代码"——如果每次换作品都要改组件，这个模板就只是个一次性页面。配置化后，分类展示和相册管理都是数据驱动，响应式布局一次做好。

## 那个 P0 回归：nginx types 块

部署链路里最严重的问题是 nginx 配置中 `types` 块写法错误，导致全站 `Content-Type` 退化。后果是浏览器把 CSS、JS 当文本处理，页面直接失去样式和交互——属于"页面能打开但完全不可用"的故障。这类回归之所以危险，是因为构建和测试都通过，只有真正部署到 nginx 才暴露。修法就是补正 types 块写法，并验证每种资源类型的响应头。

## 两条部署路径

- 腾讯云 EdgeOne Pages：提供一键部署按钮与模板，适合不想碰服务器的使用者。
- Dockerfile + nginx 自托管：适合需要自己掌控环境的使用者。

两条路径都要保证同一次构建产物一致。补齐 OG / Twitter Card 与 JSON-LD 结构化数据，让分享卡片和搜索摘要正确——画廊类站点很依赖社交分享，元数据缺失等于白做。

## 逻辑排查

对模板整体做了一轮排查，修复若干真实缺陷并加固稳健性。模板被很多人复制使用，一个边界条件的疏漏会被放大到所有使用者身上。

## 交付与边界

模板代码托管在私有仓库维护，线上演示站公开可访问。仓库不含真实摄影作品授权之外的素材。
