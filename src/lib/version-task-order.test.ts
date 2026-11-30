import assert from "node:assert/strict";
import test from "node:test";
import { hasSameTasks, moveTaskInOrder, taskOrderDestination } from "./version-task-order.ts";

test("mueve tareas en ambos sentidos y conserva la lista original", () => {
  const original = ["a", "b", "c", "d"];
  assert.deepEqual(moveTaskInOrder(original, 0, 3), ["b", "c", "d", "a"]);
  assert.deepEqual(moveTaskInOrder(original, 3, 0), ["d", "a", "b", "c"]);
  assert.deepEqual(moveTaskInOrder(original, 1, 2), ["a", "c", "b", "d"]);
  assert.deepEqual(moveTaskInOrder(original, 1, 1), original);
  assert.deepEqual(moveTaskInOrder(original, 1, 4), original);
  assert.deepEqual(original, ["a", "b", "c", "d"]);
});

test("una operación requiere toda la versión sin IDs repetidos ni ajenos", () => {
  assert.equal(hasSameTasks(["b", "a"], ["a", "b"]), true);
  assert.equal(hasSameTasks(["a"], ["a", "b"]), false);
  assert.equal(hasSameTasks(["a", "c"], ["a", "b"]), false);
  assert.equal(hasSameTasks(["a", "a"], ["a", "b"]), false);
});

test("la posición de arrastre cambia al cruzar el centro de otra fila", () => {
  const centers = [20, 85, 145, 220];
  assert.equal(taskOrderDestination(centers, 0, 84), 0);
  assert.equal(taskOrderDestination(centers, 0, 86), 1);
  assert.equal(taskOrderDestination(centers, 0, 230), 3);
  assert.equal(taskOrderDestination(centers, 3, 10), 0);
});
