---
title: Omnivision 品牌官网前端
description: 品牌官网前端重构项目，使用 React + Vite + TypeScript 实现组件化页面与响应式布局。
publishedAt: 2026-08-25
status: active
category: 企业官网
tech: [React, TypeScript, Vite]
modules:
  - name: 页面区块组件
    description: 将品牌首页拆成可复用的导航、按钮、卡片与内容区块。
    features:
      - 公共按钮与卡片独立维护
      - 区块按页面组合拼装
      - 改版无需整页重写
  - name: 交互与表单
    description: 基于无障碍原语封装交互组件并接入表单校验。
    features:
      - Radix UI 提供无障碍基础
      - react-hook-form 负责表单状态与校验
      - 交互样式集中在主题层
  - name: 主题与响应式
    description: 设计变量统一管理，覆盖桌面、平板与移动端断点。
    features:
      - 颜色、间距与字号走设计变量
      - 多断点响应式布局
      - 静态资源随前端工程一起维护
roles:
  - name: 前端维护者
    scope: 维护组件、页面区块与工程配置
  - name: 代码评审者
    scope: 通过检查与测试守住改动质量
workflow:
  - label: 组件拆分
    status: 按页面区块沉淀通用组件
  - label: 页面拼装
    status: 用组件组合出完整页面
  - label: 质量校验
    status: TypeScript、ESLint 与 Vitest 逐项检查
  - label: 提交门禁
    status: husky 在提交前触发校验
integrations: [React, TypeScript, Vite, Radix UI, react-hook-form, ESLint, Vitest, husky]
cover: /images/projects/omnivision-brand.svg
demoUrl: https://www.omnivision-group.com/
screenshots:
  - src: /images/projects/omnivision-brand/home.jpg
    alt: 豪威集团官网首页
    title: 品牌官网首页
    caption: 集团官网首页，最新发布横幅与新闻轮播。
    viewport: desktop
    width: 1440
    height: 900
sourceVisibility: private
---

## 项目背景

Omnivision 品牌官网要从静态页面升级为可维护的前端工程：页面由组件拼装，样式与交互统一管理，后续改版不必整页重写。这类重构的成败不在首版还原得多像，而在半年后加一个页面时，是"拼几个区块"还是"再复制一份页面"。

## 我做了什么

负责组件化页面与样式体系重构，统一品牌视觉与移动端表现。角色分前端维护者和代码评审者——前者维护组件、页面区块与工程配置，后者通过检查和测试守住改动质量。

## 组件化：拆到什么粒度

按页面区块拆分组件，公共按钮、卡片、导航独立维护，区块按页面组合拼装。拆的粒度是个权衡：太粗等于没拆，改版还是要重写整页；太细则页面变成几十个小组件的拼图，维护成本反而上升。最终以"能被两个以上页面复用的区块"作为拆分标准。

## 交互与表单

交互组件基于 Radix UI 的无障碍原语封装——键盘操作、焦点管理、ARIA 属性这些繁琐但重要的细节交给成熟基础，而不是自己从头实现。表单校验用 react-hook-form 体系，交互样式集中在主题层。把样式和交互逻辑分开，是为了让品牌视觉调整时不用翻遍每个组件。

## 主题与响应式

颜色、间距、字号走设计变量，响应式断点覆盖桌面、平板和移动端。静态资源随前端工程一起维护。设计变量的价值在改版时体现：品牌色调整只改变量定义，不需要全局搜索替换。

## 质量门禁

工程内置 TypeScript 检查、ESLint、Vitest 与 husky 提交钩子。流程是：组件拆分 → 页面拼装 → 逐项校验 → 提交门禁触发。对组件化工程来说，检查比手写代码更重要——组件被到处复用，一个类型错误会扩散到所有引用它的页面。

## 交付与边界

源码托管在私有仓库，不对外提供访问。仓库包含前端工程与静态资源，不包含后端接口实现。
