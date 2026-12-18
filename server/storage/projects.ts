import { z } from "zod";
import { ApiError } from "@shared/errors";
import { newId } from "@shared/ids";
import type { DataPaths } from "@server/paths";
import { locks } from "@server/locks";
import { readJson, writeJson } from "@server/storage/fsutil";

export const projectSchema = z.strictObject({
  id: z.string(),
  name: z.string().min(1).max(60),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type Project = z.infer<typeof projectSchema>;

const fileSchema = z.strictObject({
  version: z.literal(1),
  projects: z.array(projectSchema),
});

export class ProjectStore {
  constructor(private readonly paths: DataPaths) {}

  private key(userId: string): string {
    return `projects:${userId}`;
  }

  async list(userId: string): Promise<Project[]> {
    const raw = await readJson<unknown>(this.paths.projectsFile(userId), null);
    const parsed = fileSchema.safeParse(raw);
    return parsed.success ? parsed.data.projects : [];
  }

  async create(userId: string, name: string): Promise<Project> {
    return locks.withLock(this.key(userId), async () => {
      const projects = await this.list(userId);
      const stamp = new Date().toISOString();
      const project: Project = {
        id: newId(),
        name: name.trim(),
        createdAt: stamp,
        updatedAt: stamp,
      };
      await writeJson(this.paths.projectsFile(userId), {
        version: 1,
        projects: [...projects, project],
      });
      return project;
    });
  }

  async rename(userId: string, id: string, name: string): Promise<Project> {
    return locks.withLock(this.key(userId), async () => {
      const projects = await this.list(userId);
      const project = projects.find((entry) => entry.id === id);
      if (!project) throw new ApiError("NOT_FOUND", "Project not found");
      const updated: Project = {
        ...project,
        name: name.trim(),
        updatedAt: new Date().toISOString(),
      };
      await writeJson(this.paths.projectsFile(userId), {
        version: 1,
        projects: projects.map((entry) => (entry.id === id ? updated : entry)),
      });
      return updated;
    });
  }

  async remove(userId: string, id: string): Promise<void> {
    await locks.withLock(this.key(userId), async () => {
      const projects = await this.list(userId);
      if (!projects.some((entry) => entry.id === id)) {
        throw new ApiError("NOT_FOUND", "Project not found");
      }
      await writeJson(this.paths.projectsFile(userId), {
        version: 1,
        projects: projects.filter((entry) => entry.id !== id),
      });
    });
  }
}
