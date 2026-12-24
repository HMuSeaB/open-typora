import test from "node:test";
import assert from "node:assert/strict";

const { tabCloseTargets, executeGroupedClose } = await import("../src/tabActions.ts");

const doc = (id, name, path, content, savedContent = content) => ({
  id,
  name,
  path,
  content,
  savedContent,
});

test("tabCloseTargets excludes untitled drafts from saved tabs", () => {
  const docs = [
    doc("draft-empty", "未命名.md", null, ""),
    doc("saved-file", "a.md", "/tmp/a.md", "ok"),
    doc("dirty-file", "b.md", "/tmp/b.md", "new", "old"),
    doc("dirty-draft", "草稿.md", null, "abc", ""),
  ];
  assert.deepEqual(tabCloseTargets(docs, "saved-file", "saved"), ["saved-file"]);
  assert.deepEqual(tabCloseTargets(docs, "saved-file", "others"), ["draft-empty", "dirty-file", "dirty-draft"]);
  assert.deepEqual(tabCloseTargets(docs, "dirty-file", "left"), ["draft-empty", "saved-file"]);
  assert.deepEqual(tabCloseTargets(docs, "saved-file", "right"), ["dirty-file", "dirty-draft"]);
  assert.deepEqual(tabCloseTargets(docs, "missing", "left"), []);
  assert.deepEqual(tabCloseTargets(docs, "missing", "right"), []);
  assert.deepEqual(tabCloseTargets(docs, "missing", "others"), ["draft-empty", "saved-file", "dirty-file", "dirty-draft"]);
});

test("executeGroupedClose aborts the entire group when any confirmation is canceled", async () => {
  const docs = [
    doc("keep", "keep.md", "/tmp/keep.md", "k"),
    doc("dirty-1", "one.md", "/tmp/one.md", "new1", "old1"),
    doc("dirty-2", "two.md", "/tmp/two.md", "new2", "old2"),
  ];
  const saved = [];
  const discarded = [];
  const prompts = [];
  const result = await executeGroupedClose({
    documents: docs,
    activeId: "keep",
    targetIds: ["dirty-1", "dirty-2"],
    confirmClose: async name => {
      prompts.push(name);
      return name === "two.md" ? "cancel" : "save";
    },
    save: async record => {
      saved.push(record.id);
      return true;
    },
    discard: async record => {
      discarded.push(record.id);
    },
  });
  assert.equal(result.committed, false);
  assert.deepEqual(prompts, ["one.md", "two.md"]);
  assert.deepEqual(saved, []);
  assert.deepEqual(discarded, []);
  assert.deepEqual(result.remaining.map(item => item.id), ["keep", "dirty-1", "dirty-2"]);
  assert.deepEqual(result.closed, []);
  assert.equal(result.nextActiveId, "keep");
});

test("executeGroupedClose aborts without removing or discarding tabs if any save fails", async () => {
  const docs = [
    doc("keep", "keep.md", "/tmp/keep.md", "k"),
    doc("discard-file", "discard.md", "/tmp/discard.md", "new", "old"),
    doc("save-ok", "ok.md", "/tmp/ok.md", "new", "old"),
    doc("save-fail", "fail.md", "/tmp/fail.md", "new", "old"),
  ];
  const discarded = [];
  const saved = [];
  const result = await executeGroupedClose({
    documents: docs,
    activeId: "keep",
    targetIds: ["discard-file", "save-ok", "save-fail"],
    confirmClose: async name => (name === "discard.md" ? "discard" : "save"),
    save: async record => {
      saved.push(record.id);
      return record.id !== "save-fail";
    },
    discard: async record => {
      discarded.push(record.id);
    },
  });
  assert.equal(result.committed, false);
  assert.deepEqual(saved, ["save-ok", "save-fail"]);
  assert.deepEqual(discarded, []);
  assert.deepEqual(result.remaining.map(item => item.id), ["keep", "discard-file", "save-ok", "save-fail"]);
});

test("executeGroupedClose confirms all, saves, reloads discarded files, and falls back activeId safely", async () => {
  const docs = [
    doc("clean", "clean.md", "/tmp/clean.md", "c"),
    doc("dirty-save", "save.md", "/tmp/save.md", "new", "old"),
    doc("dirty-discard", "discard.md", "/tmp/discard.md", "new", "old"),
    doc("dirty-draft", "draft.md", null, "draft", ""),
  ];
  const order = [];
  const result = await executeGroupedClose({
    documents: docs,
    activeId: "dirty-save",
    targetIds: ["dirty-save", "dirty-discard", "dirty-draft"],
    confirmClose: async name => {
      order.push(`confirm:${name}`);
      return name === "save.md" ? "save" : "discard";
    },
    save: async record => {
      order.push(`save:${record.id}`);
      return true;
    },
    discard: async record => {
      order.push(`discard:${record.id}`);
    },
  });
  assert.equal(result.committed, true);
  assert.deepEqual(order, [
    "confirm:save.md",
    "confirm:discard.md",
    "confirm:draft.md",
    "save:dirty-save",
    "discard:dirty-discard",
  ]);
  assert.deepEqual(result.remaining.map(item => item.id), ["clean"]);
  assert.deepEqual(result.closed.map(item => item.id), ["dirty-save", "dirty-discard", "dirty-draft"]);
  assert.equal(result.nextActiveId, "clean");
});
