# Copy inventory

Every user-visible string, its location, and the principle it follows: say what happened, say what to
do next, never apologise, never blame the user.

## Empty states

| Where                        | Copy                                                                                                                | Notes                                                    |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Sidebar, no chats            | `Your chats will appear here.`                                                                                      | Invitation, not mood                                     |
| Sidebar, no projects         | `Group related chats into a project.`                                                                               | Explains the section's purpose                           |
| Transcript, new chat         | `What can ChatUI help with?` + `Every conversation is a Markdown file on this server. Nothing leaves your machine.` | The headline is the question; the subline is the promise |
| Library, no files            | `Nothing here yet. Attach a file from the composer and it will appear in this list.`                                | Names the action                                         |
| Project, no chats            | `No conversations in this project yet.` + `Move a chat here from its menu in the sidebar.`                          | Names the exact path                                     |
| Command palette, short query | `Type at least two characters to search.`                                                                           | States the threshold                                     |
| Command palette, no matches  | `No matches yet.`                                                                                                   | Not "nothing found"                                      |

## Buttons and controls

| Control              | Label            | aria-label                             |
| -------------------- | ---------------- | -------------------------------------- |
| New chat             | `New chat`       | —                                      |
| Library              | `Library`        | —                                      |
| New project          | `New project`    | —                                      |
| Send                 | arrow icon       | `Send message`                         |
| Stop                 | square icon      | `Stop generating`                      |
| Attach               | paperclip        | `Attach a file`                        |
| Dictate              | mic              | `Dictate a message` / `Stop dictation` |
| Search               | magnifier        | `Search`                               |
| Drawer toggle        | panel icon       | `Open menu` / `Close menu`             |
| Chat overflow        | ellipsis         | `Actions for {title}`                  |
| Conversation actions | ellipsis         | `Conversation actions`                 |
| Feedback             | thumbs           | `Good reply` / `Bad reply`             |
| Remove attachment    | x                | `Remove {filename}`                    |
| Copy table           | —                | text: `Copy as rows` → `Copied rows`   |
| Copy code            | —                | text: `Copy` → `Copied`                |
| Retry a failed reply | `Retry`          | —                                      |
| Jump to latest       | `Jump to latest` | —                                      |
| Sign out             | `Sign out`       | —                                      |

## Confirmations

| Dialog          | Title                 | Body                                                                    | Action                |
| --------------- | --------------------- | ----------------------------------------------------------------------- | --------------------- |
| Delete chat     | `Delete "{title}"?`   | `The Markdown file is removed from this server. This cannot be undone.` | `Delete conversation` |
| Rename chat     | `Rename conversation` | —                                                                       | `Save`                |
| New project     | `New project`         | `Projects group related conversations.`                                 | `Create project`      |
| Move to project | `Move to project`     | —                                                                       | `Move`                |
| Change password | `Change password`     | `Changing it signs you out everywhere else.`                            | `Change password`     |

Naming is consistent: an action keeps one name from trigger to result. "Delete" in the menu produces
"Delete conversation" in the confirmation and "Delete" in the sentence; the toast never says
"Removed successfully".

## Errors

| Condition               | Copy                                                                                                                                | Where                           |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| Wrong credentials       | `Incorrect username or password`                                                                                                    | sign-in form, `role="alert"`    |
| Account disabled        | `This account is disabled.`                                                                                                         | sign-in form                    |
| Too many attempts       | `Too many attempts. Try again in a few minutes.`                                                                                    | sign-in form                    |
| Registration closed     | `Registration is closed on this instance.`                                                                                          | register form                   |
| Username taken          | `That username is not available.`                                                                                                   | register form                   |
| Username invalid        | `Usernames use 3-32 characters: a-z, 0-9, dot, dash or underscore.`                                                                 | register form                   |
| Password too short      | `Passwords need at least 10 characters.`                                                                                            | register form                   |
| Current password wrong  | `The current password is incorrect.`                                                                                                | settings                        |
| Reply failed            | `The model did not finish this reply. Regenerate to try again.`                                                                     | transcript error turn           |
| Provider timed out      | `The model server stopped responding.`                                                                                              | transcript error turn           |
| Provider unreachable    | `The model server is unreachable` (API) / `The model server is offline. Your message stays in the box until it is back.` (composer) | both                            |
| No model configured     | `No model is configured. Ask an administrator to add a provider.`                                                                   | API, surfaced in the transcript |
| Context exceeded        | `This conversation no longer fits the model's context window`                                                                       | API                             |
| Conversation unreadable | `This conversation file could not be read and has not been changed`                                                                 | chat route                      |
| Message not sent        | `The message could not be sent`                                                                                                     | composer                        |
| Upload rejected         | `SVG files are not accepted` / `HTML files are not accepted` / `Only images, audio and text files are accepted`                     | toast                           |
| Upload too large        | `The file exceeds the upload size limit` → composer toast                                                                           | toast                           |
| Quota                   | `This account has no storage left`                                                                                                  | toast                           |
| Clipboard blocked       | `Copying is not available in this browser`                                                                                          | toast                           |
| Chat deleted            | `The conversation could not be moved` / `That message could not be deleted`                                                         | toast                           |
| Missing page            | `404` + `That page does not exist. Check the address, or start a new chat from the sidebar.`                                        | error boundary                  |
| Server fault            | `Something went wrong` + `The server hit an unexpected problem. Try again, and check the server logs if it keeps happening.`        | error boundary                  |
| Conversation gone       | `This conversation is not here` + `It may have been deleted, or it belongs to another account. Start a new chat from the sidebar.`  | chat route                      |

## Placeholders and hints

| Field             | Placeholder / hint                                                                     |
| ----------------- | -------------------------------------------------------------------------------------- |
| Composer          | `Ask anything` · `Ask anything, or attach an image` · `Add a note about these files`   |
| Disclaimer        | `ChatUI can make mistakes. Check important info.`                                      |
| Provider base URL | `http://127.0.0.1:8080/v1`, hint `OpenAI-compatible endpoint, including the /v1 path.` |
| Provider key      | hint `Stored write-only; it is never shown again.`                                     |
| Provider name     | `Local llama.cpp`                                                                      |
| Search            | `Search chats and messages`                                                            |
| Project name      | field label `Project name`                                                             |
| Chat title        | field label `Title`                                                                    |

## Toasts

`Copied to clipboard` · `Provider added` · `Provider removed` · `Connection verified` ·
`Registration open` / `Registration closed` · `Promoted to admin` / `Demoted to member` ·
`Account disabled` / `Account enabled`.

## Banners

- Instance notice: admin-authored text, `role="status"`.
- Streaming announcement (screen readers only): the tail of the streamed reply, then `Reply finished.`

## Reply blocks

| Where                 | String                                                              |
| --------------------- | ------------------------------------------------------------------- |
| Preview card idle     | `Load preview`                                                      |
| Preview card warning  | `Runs inside a sandbox with no network and no access to this page.` |
| Block parse failure   | `This block could not be read, so it is shown as text instead.`     |
| Chart with no data    | `This chart has no numbers to draw.`                                |
| Quiz before answering | `Choose an answer`                                                  |
| Quiz after answering  | `Correct` / `Not quite`                                             |

## Tools and files

| Where                  | String                                                                                       |
| ---------------------- | -------------------------------------------------------------------------------------------- |
| Chip, running          | `running`                                                                                    |
| Chip, failed           | `failed`                                                                                     |
| Chip names             | `Calculator`, `Current time`, `Searched earlier chats`, `Created a file`, `Suggested a note` |
| Chip detail link       | `Open the file`                                                                              |
| Memory suggestion      | `Save note` · `Saved to memory` · `Note saved` · `The note could not be saved`               |
| Tool limit             | `The model kept calling tools, so the reply was stopped`                                     |
| File card              | `Open` · `Download` · `Text` · `1.2 kB`                                                      |
| Library, created files | `Files replies created`                                                                      |
| Library, empty         | `No attachments yet. Add a file from the composer and it will appear in this list.`          |

## Data panel

| Where            | String                                                                                                |
| ---------------- | ----------------------------------------------------------------------------------------------------- |
| Export row       | `Export everything` · `Every conversation as Markdown, plus your notes, in one JSON file.` · `Export` |
| Import row       | `Import an export` · `You will see what is inside before anything is written.` · `Choose file`        |
| Preview head     | `3 conversations, 2 notes · 1 already exists`                                                         |
| Conflict choice  | `Conversations that already exist` · `Skip them` · `Replace them` · `Keep both`                       |
| Preview actions  | `Import now` · `Working…`                                                                             |
| Not JSON         | `That file is not JSON. Choose the file you exported from ChatUI.`                                    |
| Import result    | `2 imported, 1 skipped` · `Nothing to import` · `The import did not finish. Try again.`               |
| Rejected entries | `1 file cannot be read and will be skipped.`                                                          |
