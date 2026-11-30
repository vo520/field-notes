---
title: 机器人产品展示站
description: 基于 BuildAdmin Nuxt 前端改造的四足机器人产品展示站，覆盖绝影 X30 与 X500 系列的产品列表、筛选与多语言详情页。
publishedAt: 2026-11-06
status: completed
category: 企业官网
tech: [Nuxt 3, Vue 3, TypeScript, Element Plus]
modules:
  - name: 产品列表与筛选
    description: 重构产品列表页，把产品数据收敛为独立数据源。
    features:
      - 筛选功能与列表重构
      - 产品数据收敛到独立数据文件（data/products.ts）
      - 产品导航数据独立维护（productNav.ts）
  - name: 系列产品详情页
    description: 为 X30 与 X500 系列搭建可复用的产品详情组件。
    features:
      - X30 与 X500 Pro Max 产品详情页
      - 产品配色切换、规格表、视频弹层
      - 抽屉二级菜单与搜索弹层
  - name: 多语言
    description: 中英文文案分离维护。
    features:
      - lang 目录 globs-en / globs-zh-cn 双语包
  - name: SPA 稳定性
    description: 修复单页路由往返后的运行时问题。
    features:
      - 修复 SPA 往返后运行时不初始化与旧实例残留
      - 修复抽屉二级菜单状态残留
      - 修复搜索弹层输入框无法聚焦
roles:
  - name: 访客
    scope: 浏览产品列表与系列详情
  - name: 内容维护者
    scope: 通过独立数据文件维护产品信息与文案
workflow:
  - label: 产品数据整理
    status: 机型、规格与配色收敛为数据文件
  - label: 组件复用
    status: 详情页按系列复用产品组件
  - label: 多语言适配
    status: 中英文案分离与切换
  - label: 全局排查
    status: 整合模块、清理死资源与未用依赖
integrations: [Nuxt 3, Vue 3, Element Plus, BuildAdmin]
cover: /images/projects/build-admin-nuxt.svg
sourceVisibility: public
repoUrl: https://gitee.com/vo520/build-admin-nuxt
---

## 项目背景

四足机器人产品线要对外展示 X30 与 X500 两个系列，机型参数多，还要中英文两套文案。底座选了 BuildAdmin 的 Nuxt 前端：它自带后台骨架和表格、弹窗组件，改造成产品站比从零搭省事。但「后台能管理品类」和「访客能看懂产品」是两种信息组织方式，这个项目的实际工作是把后台骨架改造成前台产品站，而不是往上面加几个页面。

## 我做了什么

改造拆成四步，对应四类交付物：

- **产品数据整理**：把机型、规格、配色从散落的模板里收敛到 `data/products.ts`，导航数据另放 `productNav.ts`。
- **组件复用**：X30 与 X500 Pro Max 的详情页共用一组产品组件，配色切换、规格表、视频弹层都做成通用件。
- **多语言适配**：文案进 `lang` 目录，按 `globs-en` / `globs-zh-cn` 分包。
- **全局排查**：清理死资源与未用依赖。

## 为什么数据要先收敛

列表页要筛选、详情页要展示规格，两处本来各写一份数据。机型一多，同一台机器的参数在两处改两次是迟早的事。收敛成独立文件后，列表和详情只读这一个来源，新增机型不用改组件。导航数据单独维护，是因为它的变化频率和产品不同——改导航不该触发产品数据的改动。

## 单页往返的三个真问题

SPA 项目里「点进去没问题、返回再进去就出错」最难查。这一轮修了三处：路由往返后运行时不初始化、旧实例残留；抽屉二级菜单状态残留；搜索弹层输入框无法聚焦。共同点是首次加载都正常，只在组件复用、状态残留的路径上暴露。修法不是重渲染整页，而是把初始化和销毁边界重新对齐路由生命周期。

## 多语言怎么落

中英文案分包后，页面结构不变，变的是文案来源。好处是新增语言不用碰组件；代价是产品数据里的文案也要跟着语言维度走，所以数据文件和语言包是两条独立维护的线。

## 交付与边界

站点代码发布在公开仓库（Gitee），包含产品站完整前端。仓库不含后台服务端配置与真实商业数据，机型参数是展示用的结构化数据。
