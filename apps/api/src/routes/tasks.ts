import { Router } from "express";
import { prisma } from "@ap/db";
import { createTaskInput, listTasksQuery, updateTaskInput } from "@ap/shared";
import { currentUser } from "../lib/auth";
import { notFound } from "../lib/errors";

export const tasksRouter = Router();

const toDate = (v: string | null | undefined) => (v === undefined ? undefined : v === null ? null : new Date(v));

tasksRouter.get("/", async (req, res) => {
  const user = currentUser(req);
  const { status } = listTasksQuery.parse(req.query);
  const tasks = await prisma.task.findMany({
    where: { userId: user.id, status: status ?? { not: "ARCHIVED" } },
    orderBy: [{ status: "asc" }, { priority: "asc" }, { dueAt: { sort: "asc", nulls: "last" } }],
  });
  res.json({ tasks });
});

tasksRouter.post("/", async (req, res) => {
  const user = currentUser(req);
  const input = createTaskInput.parse(req.body);
  const task = await prisma.task.create({
    data: { ...input, dueAt: toDate(input.dueAt), userId: user.id, source: "manual" },
  });
  res.status(201).json({ task });
});

tasksRouter.patch("/:id", async (req, res) => {
  const user = currentUser(req);
  const input = updateTaskInput.parse(req.body);
  const { count } = await prisma.task.updateMany({
    where: { id: req.params.id, userId: user.id },
    data: {
      ...input,
      dueAt: toDate(input.dueAt),
      scheduledAt: toDate(input.scheduledAt),
      ...(input.status ? { completedAt: input.status === "DONE" ? new Date() : null } : {}),
    },
  });
  if (count === 0) throw notFound("Task");
  res.json({ task: await prisma.task.findUnique({ where: { id: req.params.id } }) });
});

tasksRouter.delete("/:id", async (req, res) => {
  const user = currentUser(req);
  const { count } = await prisma.task.deleteMany({ where: { id: req.params.id, userId: user.id } });
  if (count === 0) throw notFound("Task");
  res.status(204).end();
});
