import type { ChatSummaryDto, ModelDto, ProjectDto, SessionDto } from "~/lib/dto";

export interface ShellData {
  session: SessionDto;
  chats: ChatSummaryDto[];
  projects: ProjectDto[];
  models: ModelDto[];
}
