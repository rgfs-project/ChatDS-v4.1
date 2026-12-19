import { getContext } from "@server/singleton";
import { hashPassword } from "@server/auth/passwords";
import { normaliseUsername } from "@server/storage/users";
import { newId } from "@shared/ids";
import type { ChatFile } from "@shared/chat-format";
import { serializeChatFile } from "@shared/chat-format";
import { writeFileAtomic } from "@server/storage/fsutil";
import { UsernameTakenError } from "@server/storage/users";

const USERNAME = "demo";
const PASSWORD = "demo-password-1";

const PROMPT = "Help me plan a Sunday roast for six people.";

const REPLY = `Here is a plan that keeps the oven free at the right moments.

## Menu

1. **Roast chicken** with lemon and thyme
2. **Roast potatoes** in goose fat
3. **Honey carrots** and buttered greens
4. **Yorkshire puddings**
5. **Gravy** from the roasting tin

## Shopping list

| Item | Amount | Notes |
| --- | --- | --- |
| Chicken | 2.2 kg | Free-range if you can |
| Potatoes | 1.5 kg | Maris Piper |
| Carrots | 700 g | Chantenay are sweet |
| Flour | 100 g | For the puddings |
| Eggs | 2 | Room temperature |

> **Timing:** potatoes in at 12:40, chicken at 13:00, puddings at 13:35. Rest the bird for 15 minutes while the puddings finish.

Total oven time is about 1 h 45 m, and nothing needs a second shelf until the puddings go in.`;

async function main(): Promise<void> {
  const ctx = await getContext();
  const username = normaliseUsername(USERNAME);
  let user = await ctx.users.findByUsername(username);
  if (!user) {
    try {
      user = await ctx.users.create({
        id: newId(),
        username,
        role: "admin",
        status: "active",
        passwordHash: await hashPassword(PASSWORD),
      });
      process.stdout.write(`created user "${username}" with password "${PASSWORD}"\n`);
    } catch (error) {
      if (error instanceof UsernameTakenError) {
        user = await ctx.users.findByUsername(username);
      } else {
        throw error;
      }
    }
  }
  if (!user) throw new Error("demo user could not be created");

  const created = await ctx.chats.create(user.id, {
    title: "Sunday roast for six",
    temporary: false,
    projectId: null,
    modelId: null,
  });

  const now = new Date();
  const stamp = now.toISOString();
  const chat: ChatFile = {
    formatVersion: 1,
    title: "Sunday roast for six",
    createdAt: created.file.createdAt,
    updatedAt: stamp,
    messages: [
      {
        type: "user",
        id: newId(),
        body: PROMPT,
        attachments: [],
      },
      {
        type: "assistant",
        id: newId(),
        body: REPLY,
        status: "complete",
        reasoning: {
          text: "Six people, one oven. I will lead with a menu, then the shopping list, then the timing that keeps everything from colliding.",
        },
        provider: "preview",
        model: "preview-model",
      },
      {
        type: "user",
        id: newId(),
        body: "Can you turn the timing into a short checklist?",
        attachments: [],
      },
      {
        type: "assistant",
        id: newId(),
        body: `\`\`\`text
12:40  potatoes in (200 °C)
13:00  chicken in, baste at 13:30
13:35  puddings in, carrots on the hob
13:50  rest the bird, make gravy
14:05  serve
\`\`\`

Escape hatch: if the bird is behind, hold the puddings back and cover the potatoes with foil.`,
        status: "complete",
        provider: "preview",
        model: "preview-model",
      },
    ],
  };

  await writeFileAtomic(ctx.paths.chatFile(user.id, created.id), serializeChatFile(chat));
  process.stdout.write(`seeded conversation ${created.id} for ${username}\n`);
  await ctx.shutdown();
  process.exit(0);
}

void main().catch((error: unknown) => {
  process.stderr.write(`seeding failed: ${String(error)}\n`);
  process.exit(1);
});
