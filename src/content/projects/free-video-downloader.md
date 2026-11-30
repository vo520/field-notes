---
title: AI 视频下载总结器
description: 开源 AI 视频下载与总结工具的公开 fork，Vue 3 + FastAPI + yt-dlp + OpenAI 兼容模型接口全栈实践。
publishedAt: 2026-11-25
status: active
category: 内容创作
tech: [Vue 3, FastAPI, Python, yt-dlp, MiniMax API]
modules:
  - name: 视频解析与下载
    description: 粘贴链接后由后端解析多平台视频并提供清晰度与格式选择。
    features:
      - yt-dlp 覆盖主流音视频站点
      - FFmpeg 完成音视频合流
      - 针对特殊平台编写适配解析
  - name: AI 总结与问答
    description: 基于字幕与文本生成流式摘要、思维导图和上下文问答。
    features:
      - SSE 实时推送生成结果
      - 通过 OpenAI 兼容接口调用 MiniMax-M3
      - 交互式思维导图可缩放与导出
      - 问答紧扣当前视频字幕上下文
  - name: 字幕导出
    description: 将视频字幕整理为常见字幕文件格式供二次使用。
    features:
      - 支持 SRT、VTT 与 TXT
      - 与解析任务共用同一份字幕数据
  - name: 账号与权益
    description: 用邮箱注册登录与 JWT 鉴权区分免费用户和会员额度。
    features:
      - 无状态身份校验
      - 免费额度与会员权益区分
      - 海外支付通过 Stripe 完成
roles:
  - name: 游客
    scope: 浏览项目说明并在本地环境体验解析流程
  - name: 注册用户
    scope: 使用登录态提交解析、总结与问答任务
  - name: 会员
    scope: 使用 Stripe 支付后解锁更高额度
workflow:
  - label: 提交链接
    status: 前端收集视频地址与格式选项
  - label: 解析下载
    status: 后端调用 yt-dlp 与 FFmpeg 产出媒体文件
  - label: AI 处理
    status: MiniMax-M3 经 SSE 输出摘要并生成思维导图
  - label: 结果消费
    status: 用户查看总结、追问或导出字幕
integrations: [Vue 3, Tailwind CSS, FastAPI, yt-dlp, FFmpeg, OpenAI SDK, MiniMax-M3, JWT, Stripe]
cover: /images/projects/free-video-downloader.svg
sourceVisibility: public
repoUrl: https://github.com/vo520/free-video-downloader
---

## 项目背景

这个项目支持从多平台解析并下载音视频，再对内容做 AI 总结和思维导图整理。本仓库是公开 fork，目的是学习它的前后端架构与流式交互实现——尤其是「一个耗时任务如何从后端持续推到前端」这件事，光看文档不够，得在代码里跟着走一遍。

## 我做了什么

沿着一条完整链路拆解：提交链接 → 解析下载 → AI 处理 → 结果消费。角色按使用阶段分成游客、注册用户和会员，对应不同的能力边界。

## 解析与下载链路

前端 Vue 3 负责收集视频地址和清晰度、格式选项，下载与总结都通过接口触发。后端 FastAPI 封装 yt-dlp 的解析能力，覆盖主流音视频站点，FFmpeg 负责音视频合流；针对特殊平台另写了适配解析。这一步的现实约束是：解析成功率依赖第三方平台规则，所以「解析失败」必须是一等公民状态，而不是异常。

## 流式交互：为什么要 SSE

下载和 AI 总结都是长任务，用户不可能盯着转圈等几十秒。后端用 SSE 把下载进度和摘要生成结果实时推送到前端，摘要是边生成边显示的。思维导图基于同一份字幕与文本生成，支持缩放与导出；问答紧扣当前视频的字幕上下文，而不是放任模型自由发挥。字幕数据只解析一次，SRT / VTT / TXT 三种导出格式共用它。

## 模型接入的替换

上游 README 以 DeepSeek 为例。本地 fork 的总结器改为通过 OpenAI 兼容接口调用 MiniMax-M3，并配置独立 API Key。之所以能平滑替换，正是因为上游把模型调用收敛在兼容接口后面——这是这套代码最值得学的设计。

## 账号与权益

邮箱注册登录 + JWT 鉴权做无状态身份校验，免费额度与会员权益分开计算，海外支付通过 Stripe 完成。额度判断放在服务端，前端只负责展示，避免绕开前端直接调接口。

## 交付与边界

仓库为公开 fork，保留上游开源协议与版权声明。实际可用性依赖第三方平台规则与模型服务额度，仅用于技术学习与本地验证。
