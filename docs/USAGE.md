# Using Panda Tasker

Start with a project and a list, then give tasks statuses, dates, and enough context for the next person to act. You need a running workspace from the [quickstart](../README.md#quickstart) or access to a shared installation. The setup example assumes you are an administrator and can create a project. If someone has already granted you access to a project, start there.

## Create your first list

1. On the workspace home, choose **New project**, name it **Website refresh**, and pick a color. A project is the boundary for access, tags, and custom fields. To update the color on the project card and in the sidebar, choose **Change project color** from the project's menu.
2. Open the project and choose **Create list** from its options. Name it **Launch checklist**. A list has its own statuses and table layout. New lists start with **To do** and **Done**.
3. Add a task named **Review the homepage**, give it a due date, and leave it in **To do**. Open the task by clicking its title to add a description, checklist work as subtasks, a comment, or a file. Tasks can have one level of subtasks.
4. Change the status to **Done** once the review is complete. Open the activity history to see the status change. The workspace home summarizes project progress, upcoming deadlines, and tasks assigned to you.

## Use project and task codes

Set a project code when creating the project or leave the field blank to generate one from the name. Codes start with a letter and contain up to six letters or digits. An administrator can choose **Change project code** in the project menu. Earlier codes stay reserved for that project.

Tasks and subtasks get sequential numbers across all lists in the project. Use **Copy link** in the project or task header to share an address such as `/projects/PTS` or `/tasks/PTS-123` with people who have access. Moving a task to another project assigns a number from the destination. Earlier codes and UUID links still open the same task as long as you can access its current project.

Duplicating a task assigns a new number and copies its properties and description. Comments, attachments, and activity history stay with the original task.

## Find a task across projects

1. Select **Search tasks** in the top bar, or press **Ctrl+K** or **⌘K**. Enter a full task code such as `pts-123`, or type at least two characters to search titles, descriptions, and comments across the projects you can access.
2. Read the matching excerpt and its project and list. On desktop, use the arrow keys to move through results and see the selected task's preview. On mobile, the result itself shows the excerpt.
3. Select a result or press **Enter** to open the task. Use **Back to results** or the browser's Back button to return to the same search and continue with the next task.

## Build a view and update tasks

1. In a desktop list, edit common properties directly in the table. On a smaller screen, work from the status groups and open task details for edits.
2. Use **Filters** to narrow the results, for example to tasks still in **To do**. The list's **Search** field also accepts a current or earlier task code. Use **Group by** to organize matching rows and the sort controls to change their order. The current filters and sorting are reflected in the URL.
3. Open **Columns** to choose visible columns and change their order or aggregation. Resize columns in the table. Use **Save view** to make the view the list default, or **Reset view** to clear the active view and return to manual order.
4. Select rows with checkboxes or Shift-click to select a range. Bulk actions support up to 500 tasks in one project. For a status update spanning several lists, choose a status for each list. To move tasks, choose the destination list and status.

Drag rows when using manual order. If dragging is unavailable, clear column sorting.
When tasks are grouped by status, completed groups show the most recently completed tasks first instead of the manual order. You can still drag tasks into or out of them.
On mobile, drag a task by the grip below its completion button. Swipe anywhere else on the row to scroll.
To move several tasks together, tap **Select**, check the tasks you want to move,
then drag the grip of one of the checked tasks. Subtasks can be dragged together
when they share the same parent.

## Calculate a list total

A field is a property you define for the project. Its definition can be used in any list in that project. Available types include text, decimal number, currency, date, checkbox, select, and formula.

1. Open **Fields** and create decimal number fields named **Hours** and **Rate**. Check their stable keys. In a new project they will be `hours` and `rate`.
2. Create a formula field named **Estimated cost**. Enter the expression below, using the editor's suggestions if your keys differ.

   ```text
   {hours} * {rate}
   ```

3. Open **Columns** in **Launch checklist** and show all three fields. Enter `2.5` for **Hours** and `40` for **Rate** on a task. The estimated cost should be 100.
4. Set the **Estimated cost** column aggregation to **Sum**. If the task is the only one with a cost, the total is 100. Filter it out to see the total change. Aggregates use all matching rows, including rows outside the current page or in a collapsed group.

If a formula reports an unknown field, check the key rather than the label. Formula references must point to numeric, currency, or formula fields in the same project. Circular references are rejected.

## Share a project

In a [proxy-authenticated installation](AUTHENTICATION.md), ask the collaborator to sign in once so their user account exists. An administrator can open **Administration**, select **Manage projects** next to the user, select the project, and save. The collaborator should see the project on refresh.

Active project members can work with the project's tasks. Administrators can access all projects. Assign tasks to active project members or administrators. Removing project access also removes that user's assignments within the project. If a link opens to a missing project or task, have an administrator check membership and confirm the item exists.

## Set notifications or install the app

- If the server has [email delivery enabled](SELF-HOSTING.md#email), open **Settings → Notifications** to control task emails and due-date reminders. The email subject and body include the task code. Administrators can set the reminder schedule in **System settings**.
- On HTTPS or localhost, use the browser's install action or Safari's **Add to Home Screen**. You can open the installed app's shell offline. A connection is required to load task data or make edits.
