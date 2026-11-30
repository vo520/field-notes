---
title: Shopify 主题定制与维护
description: inffnitech 店铺的 Shopify 主题体系：Dawn 16 基线二开、Fleet 线上主题维护与 Fabric / Horizon 官方主题评估。
publishedAt: 2026-10-12
status: active
category: 电商平台
tech: [Liquid, Shopify CLI, Dawn, JSON Templates]
modules:
  - name: Dawn 基线二开
    description: 以 Dawn 16.0.0 为基线建立可版本控制的主题工程。
    features:
      - Dawn 16.0.0 初始化主题基线
      - .shopifyignore 目录规则修正，消除 CLI 警告
      - settings_data.json 移出版本控制（编辑器自动生成）
  - name: Fleet 线上主题维护
    description: 维护店铺线上 Fleet 主题与开发基线。
    features:
      - live 主题（Fleet-QS）与 dev 基线（Fleet-lmq）分离管理
      - header.liquid 翻译键修复（solid.solid → group.solid）
      - OS 2.0 JSON 模板编排
  - name: 官方主题评估
    description: 拉取官方新主题做本地对比评估。
    features:
      - Fabric、Horizon 主题 pull 到本地存档
      - 与现有 Fleet 主题做结构对照
  - name: 发布流程
    description: 多环境分级的安全发布链路。
    features:
      - shopify.theme.toml 配置 development / staging / production 环境
      - theme dev 本地预览 → theme check → push --unpublished → 人工验收 → 编辑器切 live
      - live 主题不从本地直推，避免误上线
roles:
  - name: 主题开发者
    scope: section / snippet / schema 的定制与检查
  - name: 店铺运营
    scope: 在主题编辑器中配置版位并切换上线
workflow:
  - label: 建立基线
    status: theme pull 拉取线上主题入版本控制
  - label: 本地改造
    status: theme dev 预览并修改 Liquid
  - label: 质量检查
    status: theme check 通过后推送 unpublished 主题
  - label: 验收上线
    status: 人工验收后在编辑器切换 live
integrations: [Shopify CLI 4.9, Liquid, Dawn 16, Fleet, Fabric, Horizon]
cover: /images/projects/shopify-themes.svg
demoUrl: https://www.inffnitech.com/
screenshots:
  - src: /images/projects/shopify-themes/store.jpg
    alt: INFFNI 店铺首页
    title: 线上店铺首页
    caption: Fleet 主题承载的线上店铺，四足机器人产品 Hero 与公告栏。
    viewport: desktop
    width: 1440
    height: 900
sourceVisibility: private
---

## 项目背景

inffnitech 店铺同时存在多个主题：线上 Fleet 承载真实流量，Dawn 基线用于二次开发沉淀，Fabric / Horizon 等官方新主题需要评估是否值得切换。核心诉求有两个——把主题改动纳入版本控制，以及保证上线链路不误伤线上主题。第二个更重要：Shopify 主题直推 live 是"改了就生效，没有暂存区"的操作。

## 我做了什么

主题定制与维护：Dawn 基线二开、Fleet 线上主题维护、官方主题评估，以及建立一条安全的发布流程。角色分主题开发者（section / snippet / schema 定制与检查）和店铺运营（在编辑器配置版位并切换上线）。

## 基线：先让版本控制干净

Dawn 16.0.0 初始化为二开基线。第一步是修正 `.shopifyignore` 目录规则，消除 CLI 警告；再把 `settings_data.json` 移出版本控制——这个文件是主题编辑器自动生成的，纳入版本控制只会产生大量无意义 diff，掩盖真正的代码改动。基线不干净，后面所有 diff 都不可信。

## 线上主题：live 只读

Fleet 按"live 只读、dev 可改"管理：线上 `Fleet-QS` 只 pull 不直推，`Fleet-lmq` 作为 dev 基线承载改动。修过 `header.liquid` 的翻译键错误（`solid.solid` → `group.solid`），这类键写错不会报错，只是对应文案不显示。OS 2.0 的 JSON 模板编排也在这套基线上维护。

## 发布流程：为什么 production 留空

`shopify.theme.toml` 按 development / staging / production 分环境配置，production 故意留空——强制走"人工在编辑器切换 live"，而不是从本地一键推上去。完整链路是：`theme dev` 本地预览 → `theme check` 检查 → `push --unpublished` 推送未发布主题 → 人工验收 → 编辑器切 live。多一步人工，是为了拦住"本地看着没问题、线上实际有问题"的情况。

## 官方主题评估

Fabric、Horizon 等官方新主题 pull 到本地存档，与现有 Fleet 做结构对照，评估迁移成本后再决定是否切换。不直接在线上试——评估新主题和改动线上主题是两件事，不能混在一起做。

## 交付与边界

主题工程托管在私有仓库。线上店铺为真实经营环境，仓库不含店铺后台配置与凭据。
