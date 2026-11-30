---
title: LikeAdmin 工单系统优化
description: 对 likeadmin 全栈管理系统做 92 轮代码评审与持续修复，并以 feat/ticket-optimize 分支完成工单模块优化。
publishedAt: 2026-11-20
status: active
category: 客户服务
tech: [Vue 3, Element Plus, Nuxt 3, ThinkPHP 8, uni-app, MySQL]
modules:
  - name: 工单模块优化
    description: 在独立分支集中优化工单链路的数据一致性与权限。
    features:
      - 升级 SQL 幂等性，避免重复执行产生脏数据
      - 修复 role_id=1 授权父链闭合问题
      - 工单相关接口与页面按同一分支交付
  - name: 多端一致性
    description: 管理端、PC 端与移动端按同一轮评审口径修复。
    features:
      - admin（Vue 3 + Element Plus）类型修复与统一错误处理
      - pc 端（Nuxt 3）类型修复与请求层统一
      - uniapp 端类型修复与工具函数收敛
  - name: 后台体验与权限
    description: 改善后台操作体验并补齐权限细节。
    features:
      - 优化左侧导航交互体验
      - 权限指令与菜单权限补齐
      - ORM 优化与 think-multi-app 升级修复 url() 500
  - name: 上传与运维
    description: 调整资源上传限制并完善失败反馈。
    features:
      - 图片视频上传限制调整
      - 上传失败提示完善
roles:
  - name: 全栈维护者
    scope: 按 review 轮次逐项修复并维护评审文档
  - name: 后台运营
    scope: 使用管理端处理工单与内容
  - name: 移动端用户
    scope: 通过 uniapp 端访问系统功能
workflow:
  - label: 评审立项
    status: 建立多轮评审清单与 qa 记录
  - label: 分端修复
    status: admin / pc / uniapp / server 按轮次修复
  - label: 工单专项
    status: feat/ticket-optimize 分支优化 SQL 与授权链
  - label: 回归提交
    status: 每轮修复独立提交并更新评审文档
integrations: [Vue 3, Element Plus, Nuxt 3, ThinkPHP 8, uni-app, MySQL]
cover: /images/projects/likeadmin.svg
sourceVisibility: public
repoUrl: https://gitee.com/vo520/likeadmin_php
---

## 项目背景

likeadmin 是一套覆盖管理端、PC 端与移动端的全栈管理系统。要在真实业务里长期使用，得先解决历史遗留的逻辑缺陷：数据库设计、权限边界和多端类型问题累积较多，直接二次开发会在看不见的地方出问题。这套系统的复杂度不在单个模块，而在四个端（admin / pc / uniapp / server）的一致——改一处权限判断，可能只有一端跟着改了。

## 我做了什么

角色是全栈维护者，按 review 轮次逐项修复并维护评审文档。工作分两条线：日常的 90 余轮全栈评审，以及工单模块的专项优化。

## 为什么用「轮次」组织

每轮评审覆盖一类问题：后端 ORM 与权限、admin 类型与错误处理、pc 与 uniapp 的请求层统一。修复内容在 REVIEW 与 qa 文档中留痕，每轮独立提交。这样做的好处是「哪一轮改了什么」可追溯，出问题能定位到具体轮次，而不是面对一大坨 diff。多端一致性按同一轮口径修复——同一条类型错误，admin、pc、uniapp 三端一起改，避免这端修好那端还错。

## 工单专项：为什么要单独开分支

工单模块的优化放在 `feat/ticket-optimize` 分支，不和日常评审混。集中处理两个问题：SQL 幂等性（重复执行不产生脏数据），以及 `role_id=1` 的授权父链闭合。单独开分支的原因很实际——工单优化涉及数据库脚本和接口、页面联动，改动面比日常修复大，混在一起会让评审 diff 失去焦点。

## 框架层的问题不要绕过

服务端基于 ThinkPHP 8。遇到 `url()` 调用导致的 500，做法是通过升级 think-multi-app 修复框架层问题，而不是在业务代码里自己打补丁绕过。后者能解一时之急，但会把 workaround 扩散到所有调用点。

## 其他收敛点

权限指令与菜单权限补齐，左侧导航交互体验优化，图片视频上传限制调整并完善失败提示。能收敛到公共请求层和工具函数的逻辑不再散落在页面里——这条原则贯彻整个评审过程。

## 交付与边界

评审已进行 90 余轮，代码全部以独立 commit 发布在公开仓库。仓库不包含任何生产环境数据与真实账号。
