/**
 * OME 基础测试
 * 使用 Node.js 内置 test runner
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { truncate, extractMessageText, formatDuration } from "../src/utils/message-utils.js";
import { resolveAgentId, isNewSession } from "../src/utils/agent-resolver.js";
import { isFileModifyingTool, DEFAULT_CONFIG } from "../src/config.js";

describe("OME Utils", () => {
  describe("message-utils", () => {
    it("truncate 应该正确截断文本", () => {
      assert.strictEqual(truncate("hello", 10), "hello");
      assert.strictEqual(truncate("hello world", 8), "hello...");
      assert.strictEqual(truncate("", 10), "");
      assert.strictEqual(truncate(null, 10), "");
    });

    it("extractMessageText 应该处理多种格式", () => {
      assert.strictEqual(extractMessageText("plain text"), "plain text");
      assert.strictEqual(extractMessageText({ content: "object text" }), "object text");
      assert.strictEqual(extractMessageText({ content: [{ type: "text", text: "array text" }] }), "array text");
      assert.strictEqual(extractMessageText(null), "");
    });

    it("formatDuration 应该格式化时间差", () => {
      assert.strictEqual(formatDuration(30000), "刚刚");
      assert.strictEqual(formatDuration(120000), "2 分钟前");
      assert.strictEqual(formatDuration(7200000), "2 小时前");
      assert.strictEqual(formatDuration(172800000), "2 天前");
    });
  });

  describe("agent-resolver", () => {
    it("应该从 ctx.agentId 解析", () => {
      const ctx = { agentId: "agent-alpha" };
      assert.strictEqual(resolveAgentId(ctx, null, DEFAULT_CONFIG), "agent-alpha");
    });

    it("应该从 sessionKey 解析", () => {
      const ctx = { sessionKey: "agent:main:channel" };
      assert.strictEqual(resolveAgentId(ctx, null, DEFAULT_CONFIG), "main");
    });

    it("应该 fallback 到默认值", () => {
      const ctx = {};
      assert.strictEqual(resolveAgentId(ctx, null, DEFAULT_CONFIG), "main");
    });

    it("应该检测新 session", () => {
      const state = { sessionId: "sess-1" };
      const ctx = { sessionId: "sess-2" };
      assert.strictEqual(isNewSession(state, ctx), true);
      
      const ctxSame = { sessionId: "sess-1" };
      assert.strictEqual(isNewSession(state, ctxSame), false);
    });
  });

  describe("config", () => {
    it("应该正确识别文件修改工具", () => {
      assert.strictEqual(isFileModifyingTool("write", {}, DEFAULT_CONFIG), true);
      assert.strictEqual(isFileModifyingTool("edit_file", {}, DEFAULT_CONFIG), true);
      assert.strictEqual(isFileModifyingTool("read", {}, DEFAULT_CONFIG), false);
    });

    it("应该检测 bash 命令中的文件操作", () => {
      assert.strictEqual(isFileModifyingTool("bash", { command: "echo test > file.txt" }, DEFAULT_CONFIG), true);
      assert.strictEqual(isFileModifyingTool("bash", { command: "ls -la" }, DEFAULT_CONFIG), false);
    });

    it("应该检测 params 中的文件路径", () => {
      assert.strictEqual(isFileModifyingTool("custom", { filePath: "/tmp/test.txt" }, DEFAULT_CONFIG), true);
      assert.strictEqual(isFileModifyingTool("custom", { path: "/tmp/test.txt" }, DEFAULT_CONFIG), true);
    });
  });
});

console.log("运行 OME 测试...");
