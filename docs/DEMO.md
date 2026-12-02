# Panda Tasker in action

Start with an empty workspace and prepare to launch the fictional Northstar website. Each GIF picks up where the previous one ends.

## 1. Create projects, lists, and statuses

Create **Studio Operations** and **Northstar Website**, then drag Northstar to the top in **Reorder projects**. Create **Launch checklist** and return to the **Northstar Website** project page. Use **Create list** from the project menu again, then return to the project page to see **Content & assets** directly below **Launch checklist**. Add **Handoff queue** to Studio Operations.

Each list starts with **To do** and **Done**. On the project page, open **Manage statuses** from the **Content & assets** section and create **In progress**. It appears below **Done**. Click the up arrow on the **In progress** row to move it above **Done**. **Launch checklist** keeps its original two statuses.

![On the Northstar Website project page, see Launch checklist first, create Content and assets beneath it, then reorder the second list’s statuses](demo/walkthrough/01-build-the-workspace.gif)

## 2. Add tasks and reuse a tag

Add **Review homepage mockup** under **To do**. In the task's tag picker, create and apply **Design review**, then assign the same project tag to **Approve homepage copy**.

![Add a task from the checklist and create a project tag that appears on two task rows](demo/walkthrough/02-create-and-tag-tasks.gif)

## 3. Attach files and insert an image

Open **Review homepage mockup**, edit the description, and paste in the mockup. You can also drop an image into the description. Use **Upload file** in **Attachments** to add a checklist and a second image. Select the image thumbnail to preview it.

![Paste a homepage mockup into the task description, upload a text file and another image, then open the image preview](demo/walkthrough/03-attach-files-and-inline-images.gif)

## 4. Complete and reorder tasks from the list

Click the circle on the **Check analytics events** row to mark it done. The task moves into the **Done** group and you can undo the change. Use the drag handle to move **Prepare redirect map** higher in the checklist.

![Complete a task with its row control, then reorder another task by dragging its handle within the checklist](demo/walkthrough/04-complete-and-reorder-tasks.gif)

## 5. Move one or several tasks to another project

Use **Move** to transfer tasks across projects. For one task, open its row menu and choose **Move to another list**. Select the destination project, list, and status. For several tasks, select their rows and choose **Move** in the bulk toolbar. The redirect, mobile layout, and page speed tasks all end up in **Studio Operations → Handoff queue**.

![Move one task with the row menu, then move two selected tasks with the bulk toolbar and open the destination list](demo/walkthrough/05-move-tasks-between-projects.gif)

## 6. Calculate estimates and filter costs

Create a decimal **Hours** field, a currency **Rate** field, and an **Est. cost** formula field with `{hours} * {rate}`. Set the estimated cost column's aggregation to **Sum** and enter hours and rates in the table. The four tasks total **€780**. Filter to **Active** to see the **€645** estimate for the three remaining open tasks.

![Define the estimated cost formula, enable Sum, enter hours and rates, and filter the list from €780 to €645](demo/walkthrough/06-estimate-and-filter-costs.gif)

The list loads query pages automatically. The same **Active** query, requested in pages of two, returns **€645** on each page because the total includes every matching task.

| Query page | Tasks returned                                              | Sum of the returned rows | Total across all matching tasks |
| ---------- | ----------------------------------------------------------- | -----------------------: | ------------------------------: |
| 1          | Review homepage mockup (€255), Approve homepage copy (€150) |                     €405 |                            €645 |
| 2          | Export launch artwork (€240)                                |                     €240 |                            €645 |

## The checklist on mobile

Browse the launch checklist as status-grouped cards and open **Review homepage mockup** to see the inline image. These captures use dark mode.

![Two mobile screens in dark mode. On the left, the launch checklist shows tagged tasks and a completed task. On the right, the open task shows the homepage mockup in its description.](demo/walkthrough/mobile-side-by-side.png)

[Checklist at full size](demo/walkthrough/mobile-checklist.png) · [Task details at full size](demo/walkthrough/mobile-inline-image.png)

## More views

See how a populated workspace looks with project progress, deadlines, subtasks, and team discussion. The short status demo shows a task moving to **In review** and the change appearing in its activity feed.

- Desktop · [Workspace overview](demo/desktop-overview.png), [Checklist with subtotals](demo/desktop-list.png), [Task with subtasks and comments](demo/desktop-task.png)
- Mobile · [Status groups](demo/mobile-list.png), [Task details](demo/mobile-task.png)
- GIF · [Send a task to review](demo/task-status-workflow.gif)
