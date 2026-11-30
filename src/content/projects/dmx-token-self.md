---
title: DMXAPI 令牌管理系统
description: 大模型 API 令牌的自助查询与额度管理系统：proxy/db 双模式、查询缓存、防爆破告警、审计日志与部署运维套件。
publishedAt: 2026-11-19
status: active
category: 财务管理
tech: [Nuxt 4, Nitro, SQLite, Docker, Nginx]
modules:
  - name: 令牌查询
    description: 面向使用者的令牌用量自助查询。
    features:
      - 落地页 slug 直达令牌查询页与总览页
      - 90 秒查询缓存应对上游按 IP 限频
      - 总览页 60 秒 batch 刷新、并发限制与请求去重
  - name: 管理端
    description: 令牌发放、额度申请与审核。
    features:
      - 令牌发放 / 编辑 / 删除（事务清理用量与配额）
      - 额度申请金额封顶、pending 防重复提交
      - webhook 通知贯穿发放与审核
  - name: 安全防护
    description: 面向公网的多层防护。
    features:
      - IP 限流 10 次/分钟，失败累计触发「疑似令牌爆破扫描」webhook 告警
      - HMAC cookie + scrypt 会话、密码指纹校验、2FA
      - 登录按账号维度限流，封堵伪造 XFF 绕过
      - next 回跳白名单校验，封堵反斜杠跳站变体
  - name: 审计与运维
    description: 记录可查、部署可复现。
    features:
      - query_logs / audit_logs 按日期、关键词、状态过滤与 CSV 导出
      - 租户隔离与跨浏览器共享的服务端加密令牌簿
      - deploy.sh / rollback.sh 一键部署回滚，Docker 容器 + 独立数据卷
  - name: 双运行模式
    description: 同一套代码两种数据来源。
    features:
      - proxy 模式透传上游接口查询真实令牌
      - db 模式走本地 SQLite（sql.js WASM 垫片）闭环管理端发放的令牌
roles:
  - name: 令牌使用者
    scope: 查询令牌用量、提交额度申请
  - name: 管理员
    scope: 发放令牌、审核申请、查阅审计记录
  - name: 运维
    scope: 部署、告警响应与回滚
workflow:
  - label: 申请令牌
    status: 提交申请进入 pending
  - label: 审核发放
    status: 管理员审核并 webhook 通知
  - label: 用量查询
    status: 查询页经缓存查询上游并落库
  - label: 额度申请
    status: 提交额度申请 → 审核 → 生效
  - label: 审计导出
    status: 按条件过滤并导出 CSV
integrations: [Nuxt 4, Nitro, SQLite (sql.js), Docker, Nginx, Let's Encrypt, Webhook]
cover: /images/projects/dmx-token-self.svg
demoUrl: https://token.ytn520.top/
sourceVisibility: private
---

## 项目背景

团队内部使用大模型 API 网关的令牌，上游按来源 IP 限频。多人共用出口 IP 时，查询稍频繁就把窗口打满；同时令牌的发放、额度和审计长期靠人工，谁申请、谁审批、额度怎么变都缺少记录。这套系统把「查询、发放、审核、审计」收敛到一个站点，角色分成令牌使用者、管理员和运维三种。

## 我做了什么

五块能力：令牌查询、管理端、安全防护、审计与运维、双运行模式。真正花心思的不是页面，而是「一个暴露在公网的令牌系统如何不被当成提款机」。

## 查询链路：缓存与限频的平衡

上游按 IP 限频，本站又不能无限放行。链路是：先过本站限流，再查 90 秒缓存，未命中才请求上游。落地页用 slug 直达查询页和总览页；总览页 60 秒 batch 刷新，加了并发限制与请求去重，避免一次刷新打出几十个上游请求。失败结果不缓存，并计入防爆破窗口——同 IP 失败累计到阈值就触发「疑似令牌爆破扫描」webhook 告警。这里的关键判断是：失败不能缓存，否则一次上游抖动会把错误结果锁 90 秒；但失败必须计数，否则限频形同虚设。

## 管理端：额度与审核的约束

令牌发放、编辑、删除放在事务里清理用量与配额，避免删了令牌还留着孤儿数据。额度申请做了金额封顶，pending 状态防重复提交——否则同一个人连点两次就可能生成两笔申请。发放和审核都通过 webhook 通知，让异步流程有反馈。

## 公网防护：不信任任何外来输入

会话采用 HMAC cookie + scrypt + 密码指纹，支持滑动续期与 2FA。登录限流按账号维度计算，而不是按 IP——因为 XFF 头可以伪造，按 IP 限流会被绕过。next 回跳做白名单校验，并专门封堵反斜杠这类变体（`/\evil.com`），防止登录态被带到外站。这些不是堆砌配置，每一条都对应一种真实绕过方式。

## 双模式：线上透传，本地闭环

proxy 模式透传上游接口查询真实令牌，db 模式走本地 SQLite（sql.js WASM 垫片）管理本系统发放的令牌。两套模式共用页面和审计口径，好处是测试与演示不必碰真实上游，出问题也能在本地复现。

## 审计与运维

query_logs / audit_logs 支持按日期、关键词、状态过滤并导出 CSV，跨浏览器共享的服务端加密令牌簿做租户隔离。部署提供 deploy.sh / rollback.sh 一键脚本，Docker 容器 + 独立数据卷，让回滚不丢数据。nginx 反代强制 SSR/API 响应 no-store、静态资源 immutable，避免令牌用量这类时效数据被缓存。

## 交付与边界

源码托管在私有仓库，线上站点为内部使用。仓库与文档不含任何密钥与服务器凭据。
