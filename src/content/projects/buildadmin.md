---
title: BuildAdmin 框架维护
description: 参与 BuildAdmin 快速开发框架 v2 分支维护，修复模块市场购买流程、仪表盘与部署配置。
publishedAt: 2026-11-08
status: completed
category: 内容创作
tech: [ThinkPHP 8, Vue 3, Element Plus, TypeScript]
modules:
  - name: 模块市场
    description: 修复模块购买与版本管理的交互缺陷。
    features:
      - 模块购买前强制同意协议
      - 修复文件大小计算异常
      - 完善版本选择组件行为
  - name: 后台修复
    description: 修复仪表盘与前后端逻辑缺陷。
    features:
      - dashboard 页面缺陷修复
      - 前后端联动逻辑缺陷修复
  - name: 部署配置
    description: 完善容器化部署配置。
    features:
      - Dockerfile 与 docker-compose 完善
      - 部署链路可复现
roles:
  - name: 框架维护者
    scope: 在 v2 分支定位缺陷、修复并发版
  - name: 二次开发者
    scope: 基于框架做业务系统开发
workflow:
  - label: 缺陷定位
    status: 从使用场景反推前后端链路
  - label: 分支修复
    status: 在 v2 分支最小改动修复
  - label: 联调验证
    status: 本地容器环境前后端联调
integrations: [ThinkPHP 8, Vue 3, Element Plus, TypeScript, Docker Compose]
cover: /images/projects/buildadmin.svg
sourceVisibility: public
repoUrl: https://gitee.com/vo520/buildadmin
---

## 项目背景

BuildAdmin 是基于 ThinkPHP 8 与 Vue 3 的快速开发框架，模块市场与可视化 CRUD 是核心卖点。在 v2 分支实际部署使用时，模块购买与部署环节暴露出真实缺陷，于是做了一轮针对性维护。维护这类框架有个特点：使用者把框架当底座，任何一处交互缺陷都会被放大到所有二次开发项目上，所以修复要尽量小、尽量可解释。

## 我做了什么

维护工作分三块：模块市场、后台缺陷、部署配置。角色是框架维护者，在 v2 分支定位缺陷、最小改动修复并发版。

## 模块市场：一个前置校验和一个计算错误

模块购买流程原本可以跳过「同意协议」直接购买，补上了强制同意的前置校验。同时修了文件大小计算异常——这个缺陷会让超大文件被误判，属于「不报错误但结果不对」的类型，比直接报错更难发现。版本选择组件的行为也一并补齐。

## 后台：从使用场景反推链路

dashboard 页面缺陷和前后端联动逻辑的问题，不是看代码能直接定位的。做法是从使用场景反推：运营在哪个页面做了什么动作，前端发了什么请求，后端怎么响应，再逐段验证。定位到的问题在 v2 分支独立提交，一次只解决一类，方便回看和回退。

## 部署：让配置可复现

补齐 Dockerfile 与 docker-compose，把依赖和运行环境固定下来。部署配置的价值不在于「这次能跑起来」，而在于换一台机器还能跑起来——本地容器环境联调通过，才算这块交付完成。

## 交付与边界

维护成果以 commit 形式保留在公开 fork 中，修复均为最小改动，不做与缺陷无关的重构。仓库不包含任何线上站点数据。
