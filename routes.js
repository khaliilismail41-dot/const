import express from 'express';
import { getDb } from './database.js';

const router = express.Router();

// Helper to handle async route errors
const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

// ----------------- SYSTEM OVERVIEW STATS -----------------
router.get('/stats', asyncHandler(async (req, res) => {
  const db = await getDb();
  
  // Total stats
  const projects = await db.all('SELECT id, budget, status FROM projects');
  const expenses = await db.all('SELECT amount FROM expenses');
  const tasks = await db.all('SELECT status FROM tasks');
  const resources = await db.all('SELECT status FROM resources');
  const users = await db.all('SELECT id FROM users');

  const totalBudget = projects.reduce((acc, p) => acc + p.budget, 0);
  const totalSpent = expenses.reduce((acc, e) => acc + e.amount, 0);
  const activeProjectsCount = projects.filter(p => p.status === 'In Progress').length;
  const completedProjectsCount = projects.filter(p => p.status === 'Completed').length;
  
  const pendingTasksCount = tasks.filter(t => t.status !== 'Completed').length;
  const completedTasksCount = tasks.filter(t => t.status === 'Completed').length;

  const lowStockResources = resources.filter(r => r.status === 'Low Stock').length;

  // Grouped expenses by category
  const expenseSummary = await db.all(`
    SELECT category, SUM(amount) as total 
    FROM expenses 
    GROUP BY category
  `);

  // Tasks by priority
  const taskPriority = await db.all(`
    SELECT priority, COUNT(*) as count 
    FROM tasks 
    GROUP BY priority
  `);

  res.json({
    totalProjects: projects.length,
    activeProjects: activeProjectsCount,
    completedProjects: completedProjectsCount,
    totalBudget,
    totalSpent,
    totalTasks: tasks.length,
    pendingTasks: pendingTasksCount,
    completedTasks: completedTasksCount,
    lowStockResources,
    totalUsers: users.length,
    expenseSummary,
    taskPriority
  });
}));

// ----------------- PROJECTS -----------------
// Get all projects with actual costs computed
router.get('/projects', asyncHandler(async (req, res) => {
  const db = await getDb();
  const projects = await db.all('SELECT * FROM projects');
  
  // Fetch actual expenses per project
  const expenses = await db.all(`
    SELECT project_id, SUM(amount) as total_spent 
    FROM expenses 
    GROUP BY project_id
  `);

  const expenseMap = {};
  expenses.forEach(e => {
    expenseMap[e.project_id] = e.total_spent;
  });

  const enrichedProjects = projects.map(p => ({
    ...p,
    actual_cost: expenseMap[p.id] || 0
  }));

  res.json(enrichedProjects);
}));

// Get specific project details
router.get('/projects/:id', asyncHandler(async (req, res) => {
  const db = await getDb();
  const projectId = req.params.id;

  const project = await db.get('SELECT * FROM projects WHERE id = ?', projectId);
  if (!project) {
    return res.status(404).json({ error: 'Project not found' });
  }

  // Get project expenses
  const expenses = await db.all('SELECT * FROM expenses WHERE project_id = ? ORDER BY date DESC', projectId);
  const totalSpent = expenses.reduce((acc, e) => acc + e.amount, 0);

  // Get project tasks with user names
  const tasks = await db.all(`
    SELECT t.*, u.name as assigned_to_name, u.avatar as assigned_to_avatar
    FROM tasks t
    LEFT JOIN users u ON t.assigned_to_user_id = u.id
    WHERE t.project_id = ?
    ORDER BY t.due_date ASC
  `, projectId);

  // Get project resources allocated
  const resources = await db.all(`
    SELECT r.*, pr.quantity_allocated, pr.allocation_date
    FROM project_resources pr
    JOIN resources r ON pr.resource_id = r.id
    WHERE pr.project_id = ?
  `, projectId);

  // Get project daily logs
  const logs = await db.all(`
    SELECT l.*, u.name as created_by_name
    FROM daily_logs l
    LEFT JOIN users u ON l.created_by_user_id = u.id
    WHERE l.project_id = ?
    ORDER BY l.date DESC
  `, projectId);

  res.json({
    ...project,
    actual_cost: totalSpent,
    expenses,
    tasks,
    resources,
    logs
  });
}));

// Create project
router.post('/projects', asyncHandler(async (req, res) => {
  const { name, location, budget, status, start_date, end_date, description } = req.body;
  
  if (!name || !location || budget === undefined || !status || !start_date || !end_date) {
    return res.status(400).json({ error: 'Missing required project fields' });
  }

  const db = await getDb();
  const result = await db.run(`
    INSERT INTO projects (name, location, budget, status, start_date, end_date, description)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `, name, location, Number(budget), status, start_date, end_date, description || '');

  const newProject = await db.get('SELECT * FROM projects WHERE id = ?', result.lastID);
  res.status(201).json(newProject);
}));

// Update project
router.put('/projects/:id', asyncHandler(async (req, res) => {
  const { name, location, budget, status, start_date, end_date, description } = req.body;
  const projectId = req.params.id;

  const db = await getDb();
  const project = await db.get('SELECT id FROM projects WHERE id = ?', projectId);
  if (!project) {
    return res.status(404).json({ error: 'Project not found' });
  }

  await db.run(`
    UPDATE projects 
    SET name = ?, location = ?, budget = ?, status = ?, start_date = ?, end_date = ?, description = ?
    WHERE id = ?
  `, name, location, Number(budget), status, start_date, end_date, description || '', projectId);

  const updatedProject = await db.get('SELECT * FROM projects WHERE id = ?', projectId);
  res.json(updatedProject);
}));

// Delete project
router.delete('/projects/:id', asyncHandler(async (req, res) => {
  const projectId = req.params.id;
  const db = await getDb();

  const project = await db.get('SELECT id FROM projects WHERE id = ?', projectId);
  if (!project) {
    return res.status(404).json({ error: 'Project not found' });
  }

  await db.run('DELETE FROM projects WHERE id = ?', projectId);
  res.json({ message: 'Project deleted successfully', id: projectId });
}));


// ----------------- TASKS -----------------
// Get all tasks (with optional project filtering)
router.get('/tasks', asyncHandler(async (req, res) => {
  const { project_id } = req.query;
  const db = await getDb();
  
  let query = `
    SELECT t.*, u.name as assigned_to_name, u.avatar as assigned_to_avatar, p.name as project_name
    FROM tasks t
    LEFT JOIN users u ON t.assigned_to_user_id = u.id
    LEFT JOIN projects p ON t.project_id = p.id
  `;
  const params = [];

  if (project_id) {
    query += ' WHERE t.project_id = ?';
    params.push(project_id);
  }

  query += ' ORDER BY t.due_date ASC';
  const tasks = await db.all(query, ...params);
  res.json(tasks);
}));

// Create task
router.post('/tasks', asyncHandler(async (req, res) => {
  const { project_id, title, description, assigned_to_user_id, status, priority, due_date } = req.body;

  if (!project_id || !title || !status || !priority || !due_date) {
    return res.status(400).json({ error: 'Missing required task fields' });
  }

  const db = await getDb();
  const result = await db.run(`
    INSERT INTO tasks (project_id, title, description, assigned_to_user_id, status, priority, due_date)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `, project_id, title, description || '', assigned_to_user_id || null, status, priority, due_date);

  const newTask = await db.get(`
    SELECT t.*, u.name as assigned_to_name 
    FROM tasks t 
    LEFT JOIN users u ON t.assigned_to_user_id = u.id 
    WHERE t.id = ?
  `, result.lastID);
  res.status(201).json(newTask);
}));

// Update task
router.put('/tasks/:id', asyncHandler(async (req, res) => {
  const { title, description, assigned_to_user_id, status, priority, due_date } = req.body;
  const taskId = req.params.id;

  const db = await getDb();
  const task = await db.get('SELECT id FROM tasks WHERE id = ?', taskId);
  if (!task) {
    return res.status(404).json({ error: 'Task not found' });
  }

  await db.run(`
    UPDATE tasks
    SET title = ?, description = ?, assigned_to_user_id = ?, status = ?, priority = ?, due_date = ?
    WHERE id = ?
  `, title, description || '', assigned_to_user_id || null, status, priority, due_date, taskId);

  const updatedTask = await db.get(`
    SELECT t.*, u.name as assigned_to_name, u.avatar as assigned_to_avatar
    FROM tasks t 
    LEFT JOIN users u ON t.assigned_to_user_id = u.id 
    WHERE t.id = ?
  `, taskId);
  res.json(updatedTask);
}));

// Delete task
router.delete('/tasks/:id', asyncHandler(async (req, res) => {
  const taskId = req.params.id;
  const db = await getDb();

  const task = await db.get('SELECT id FROM tasks WHERE id = ?', taskId);
  if (!task) {
    return res.status(404).json({ error: 'Task not found' });
  }

  await db.run('DELETE FROM tasks WHERE id = ?', taskId);
  res.json({ message: 'Task deleted successfully', id: taskId });
}));


// ----------------- RESOURCES -----------------
// Get all resources
router.get('/resources', asyncHandler(async (req, res) => {
  const db = await getDb();
  const resources = await db.all('SELECT * FROM resources');
  res.json(resources);
}));

// Create resource
router.post('/resources', asyncHandler(async (req, res) => {
  const { name, type, quantity, unit, unit_price, status } = req.body;

  if (!name || !type || quantity === undefined || !unit || unit_price === undefined || !status) {
    return res.status(400).json({ error: 'Missing required resource fields' });
  }

  const db = await getDb();
  const result = await db.run(`
    INSERT INTO resources (name, type, quantity, unit, unit_price, status)
    VALUES (?, ?, ?, ?, ?, ?)
  `, name, type, Number(quantity), unit, Number(unit_price), status);

  const newResource = await db.get('SELECT * FROM resources WHERE id = ?', result.lastID);
  res.status(201).json(newResource);
}));

// Update resource
router.put('/resources/:id', asyncHandler(async (req, res) => {
  const { name, type, quantity, unit, unit_price, status } = req.body;
  const resourceId = req.params.id;

  const db = await getDb();
  const resource = await db.get('SELECT id FROM resources WHERE id = ?', resourceId);
  if (!resource) {
    return res.status(404).json({ error: 'Resource not found' });
  }

  await db.run(`
    UPDATE resources
    SET name = ?, type = ?, quantity = ?, unit = ?, unit_price = ?, status = ?
    WHERE id = ?
  `, name, type, Number(quantity), unit, Number(unit_price), status, resourceId);

  const updatedResource = await db.get('SELECT * FROM resources WHERE id = ?', resourceId);
  res.json(updatedResource);
}));

// Delete resource
router.delete('/resources/:id', asyncHandler(async (req, res) => {
  const resourceId = req.params.id;
  const db = await getDb();

  const resource = await db.get('SELECT id FROM resources WHERE id = ?', resourceId);
  if (!resource) {
    return res.status(404).json({ error: 'Resource not found' });
  }

  await db.run('DELETE FROM resources WHERE id = ?', resourceId);
  res.json({ message: 'Resource deleted successfully', id: resourceId });
}));

// Project Resource Allocation
router.post('/projects/:id/resources', asyncHandler(async (req, res) => {
  const projectId = req.params.id;
  const { resource_id, quantity_allocated } = req.body;

  if (!resource_id || quantity_allocated === undefined) {
    return res.status(400).json({ error: 'Missing resource_id or quantity_allocated' });
  }

  const db = await getDb();
  const allocationDate = new Date().toISOString().split('T')[0];

  // Insert or replace allocation
  await db.run(`
    INSERT INTO project_resources (project_id, resource_id, quantity_allocated, allocation_date)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(project_id, resource_id) DO UPDATE SET
      quantity_allocated = quantity_allocated + EXCLUDED.quantity_allocated,
      allocation_date = EXCLUDED.allocation_date
  `, projectId, resource_id, Number(quantity_allocated), allocationDate);

  // Enriched allocated resource details
  const details = await db.get(`
    SELECT r.*, pr.quantity_allocated, pr.allocation_date
    FROM project_resources pr
    JOIN resources r ON pr.resource_id = r.id
    WHERE pr.project_id = ? AND pr.resource_id = ?
  `, projectId, resource_id);

  res.json(details);
}));

// Deallocate resource
router.delete('/projects/:projectId/resources/:resourceId', asyncHandler(async (req, res) => {
  const { projectId, resourceId } = req.params;
  const db = await getDb();

  await db.run('DELETE FROM project_resources WHERE project_id = ? AND resource_id = ?', projectId, resourceId);
  res.json({ message: 'Resource deallocated successfully', projectId, resourceId });
}));


// ----------------- USERS -----------------
router.get('/users', asyncHandler(async (req, res) => {
  const db = await getDb();
  const users = await db.all('SELECT * FROM users');
  res.json(users);
}));

router.post('/users', asyncHandler(async (req, res) => {
  const { name, role, email, avatar } = req.body;
  if (!name || !role || !email) {
    return res.status(400).json({ error: 'Missing required user fields' });
  }

  const db = await getDb();
  const defaultAvatar = 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150';
  
  const result = await db.run(`
    INSERT INTO users (name, role, email, avatar)
    VALUES (?, ?, ?, ?)
  `, name, role, email, avatar || defaultAvatar);

  const newUser = await db.get('SELECT * FROM users WHERE id = ?', result.lastID);
  res.status(201).json(newUser);
}));


// ----------------- EXPENSES -----------------
router.get('/projects/:id/expenses', asyncHandler(async (req, res) => {
  const projectId = req.params.id;
  const db = await getDb();
  const expenses = await db.all('SELECT * FROM expenses WHERE project_id = ? ORDER BY date DESC', projectId);
  res.json(expenses);
}));

router.post('/projects/:id/expenses', asyncHandler(async (req, res) => {
  const projectId = req.params.id;
  const { category, amount, description, date } = req.body;

  if (!category || amount === undefined || !description || !date) {
    return res.status(400).json({ error: 'Missing expense fields' });
  }

  const db = await getDb();
  const result = await db.run(`
    INSERT INTO expenses (project_id, category, amount, description, date)
    VALUES (?, ?, ?, ?, ?)
  `, projectId, category, Number(amount), description, date);

  const newExpense = await db.get('SELECT * FROM expenses WHERE id = ?', result.lastID);
  res.status(201).json(newExpense);
}));

router.delete('/expenses/:id', asyncHandler(async (req, res) => {
  const expenseId = req.params.id;
  const db = await getDb();

  const expense = await db.get('SELECT id FROM expenses WHERE id = ?', expenseId);
  if (!expense) {
    return res.status(404).json({ error: 'Expense not found' });
  }

  await db.run('DELETE FROM expenses WHERE id = ?', expenseId);
  res.json({ message: 'Expense deleted successfully', id: expenseId });
}));


// ----------------- DAILY LOGS -----------------
router.get('/projects/:id/logs', asyncHandler(async (req, res) => {
  const projectId = req.params.id;
  const db = await getDb();
  
  const logs = await db.all(`
    SELECT l.*, u.name as created_by_name
    FROM daily_logs l
    LEFT JOIN users u ON l.created_by_user_id = u.id
    WHERE l.project_id = ?
    ORDER BY l.date DESC
  `, projectId);

  res.json(logs);
}));

router.post('/projects/:id/logs', asyncHandler(async (req, res) => {
  const projectId = req.params.id;
  const { date, created_by_user_id, weather, work_done, issues_faced, safety_status } = req.body;

  if (!date || !created_by_user_id || !weather || !work_done || !safety_status) {
    return res.status(400).json({ error: 'Missing daily log fields' });
  }

  const db = await getDb();
  const result = await db.run(`
    INSERT INTO daily_logs (project_id, date, created_by_user_id, weather, work_done, issues_faced, safety_status)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `, projectId, date, created_by_user_id, weather, work_done, issues_faced || '', safety_status);

  const newLog = await db.get(`
    SELECT l.*, u.name as created_by_name
    FROM daily_logs l
    LEFT JOIN users u ON l.created_by_user_id = u.id
    WHERE l.id = ?
  `, result.lastID);

  res.status(201).json(newLog);
}));

export default router;
