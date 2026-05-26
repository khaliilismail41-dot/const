import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(__dirname, 'data');

// Ensure data folder exists
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'construction.db');

export async function getDb() {
  return open({
    filename: dbPath,
    driver: sqlite3.Database
  });
}

export async function initDb() {
  const db = await getDb();

  // Enable foreign keys
  await db.run('PRAGMA foreign_keys = ON');

  // Create Projects Table
  await db.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      location TEXT NOT NULL,
      budget REAL NOT NULL,
      status TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      description TEXT
    )
  `);

  // Create Users Table
  await db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      role TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      avatar TEXT
    )
  `);

  // Create Tasks Table
  await db.exec(`
    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      description TEXT,
      assigned_to_user_id INTEGER,
      status TEXT NOT NULL,
      priority TEXT NOT NULL,
      due_date TEXT NOT NULL,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
      FOREIGN KEY (assigned_to_user_id) REFERENCES users(id) ON DELETE SET NULL
    )
  `);

  // Create Resources Table
  await db.exec(`
    CREATE TABLE IF NOT EXISTS resources (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      type TEXT NOT NULL,
      quantity REAL NOT NULL,
      unit TEXT NOT NULL,
      unit_price REAL NOT NULL,
      status TEXT NOT NULL
    )
  `);

  // Create Project Resources Table (Allocation)
  await db.exec(`
    CREATE TABLE IF NOT EXISTS project_resources (
      project_id INTEGER NOT NULL,
      resource_id INTEGER NOT NULL,
      quantity_allocated REAL NOT NULL,
      allocation_date TEXT NOT NULL,
      PRIMARY KEY (project_id, resource_id),
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
      FOREIGN KEY (resource_id) REFERENCES resources(id) ON DELETE CASCADE
    )
  `);

  // Create Expenses Table
  await db.exec(`
    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL,
      category TEXT NOT NULL,
      amount REAL NOT NULL,
      description TEXT NOT NULL,
      date TEXT NOT NULL,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    )
  `);

  // Create Daily Logs Table
  await db.exec(`
    CREATE TABLE IF NOT EXISTS daily_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      created_by_user_id INTEGER,
      weather TEXT NOT NULL,
      work_done TEXT NOT NULL,
      issues_faced TEXT,
      safety_status TEXT NOT NULL,
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
      FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE SET NULL
    )
  `);

  // Seed Data if tables are empty
  const projectCount = await db.get('SELECT COUNT(*) as count FROM projects');
  if (projectCount.count === 0) {
    console.log('Seeding database with initial construction data...');

    // Seed Projects
    await db.run(`
      INSERT INTO projects (name, location, budget, status, start_date, end_date, description) VALUES
      ('Apex Luxury Apartments', 'Downtown Chicago, IL', 2400000.00, 'In Progress', '2026-01-10', '2027-06-30', 'A 15-story mixed-use luxury residential tower featuring 120 units, a rooftop terrace, and ground-floor retail spaces.'),
      ('Bayside Bridge Retrofit', 'San Francisco Bay, CA', 5800000.00, 'In Progress', '2025-08-15', '2026-12-15', 'Seismic upgrade and structural reinforcement of the Bayside bridge spans including cable inspection and deck patching.'),
      ('Greenwood Community Center', 'Seattle, WA', 850000.00, 'Planning', '2026-07-01', '2027-02-28', 'Eco-friendly community center with sustainable wood structure, solar panel installations, and indoor sports hall.'),
      ('Oakridge Office Plaza', 'Austin, TX', 4200000.00, 'Completed', '2024-03-01', '2026-04-15', 'Three-building modern commercial office park with shared courtyard, underground parking, and smart building features.'),
      ('Highway 10 Expansion', 'San Antonio, TX', 12000000.00, 'On Hold', '2025-11-01', '2028-09-01', 'Expanding a 5-mile highway corridor to 6 lanes including concrete paving, drainage installation, and traffic signal upgrades.')
    `);

    // Seed Users
    await db.run(`
      INSERT INTO users (name, role, email, avatar) VALUES
      ('Sarah Jenkins', 'Project Manager', 'sarah.j@apexbuild.com', 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=150'),
      ('David Miller', 'Contractor', 'd.miller@millersteel.com', 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150'),
      ('Elena Rostova', 'Architect', 'elena.r@designstudio.com', 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=150'),
      ('Marcus Vance', 'Site Inspector', 'marcus.v@inspectors.gov', 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=150'),
      ('John Doe', 'Client', 'john.doe@investments.com', 'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=150')
    `);

    // Seed Resources
    await db.run(`
      INSERT INTO resources (name, type, quantity, unit, unit_price, status) VALUES
      ('Structural Steel Beams', 'Material', 150.0, 'tons', 1200.00, 'Available'),
      ('Portland Cement Grade II', 'Material', 2000.0, 'bags', 15.50, 'Available'),
      ('Reinforcing Rebar Grid', 'Material', 45.0, 'tons', 950.00, 'Low Stock'),
      ('CAT 320 Hydraulic Excavator', 'Equipment', 2.0, 'units', 250.00, 'In Use'), -- Price per hour for cost calculations
      ('Liebherr LTM 1050 Crane', 'Equipment', 1.0, 'units', 450.00, 'Available'),
      ('Ready-mix Concrete Truck', 'Equipment', 5.0, 'units', 120.00, 'In Use'),
      ('Copper Wiring Spools', 'Material', 80.0, 'rolls', 320.00, 'Available')
    `);

    // Seed Project Resource Allocations
    await db.run(`
      INSERT INTO project_resources (project_id, resource_id, quantity_allocated, allocation_date) VALUES
      (1, 2, 500.0, '2026-02-15'),
      (1, 4, 1.0, '2026-01-10'),
      (1, 6, 2.0, '2026-02-01'),
      (2, 1, 80.0, '2025-09-01'),
      (2, 3, 20.0, '2025-09-10'),
      (2, 5, 1.0, '2025-10-01')
    `);

    // Seed Expenses (Actual Costs)
    await db.run(`
      INSERT INTO expenses (project_id, category, amount, description, date) VALUES
      (1, 'Materials', 120000.00, 'Foundation concrete and rebar purchase', '2026-02-18'),
      (1, 'Equipment', 45000.00, 'Excavator rental and transportation costs', '2026-01-28'),
      (1, 'Labor', 85000.00, 'Subcontractor crew payroll for site excavation', '2026-02-05'),
      (1, 'Permits', 18500.00, 'City building permits and structural authorization', '2026-01-05'),
      (2, 'Materials', 480000.00, 'High-tensile steel cables & anchors shipment', '2025-09-20'),
      (2, 'Labor', 250000.00, 'Specialized deep-water diving crew payroll', '2025-10-15'),
      (2, 'Equipment', 120000.00, 'Marine barge and heavy crane lease fees', '2025-10-02'),
      (4, 'Materials', 1800000.00, 'Glass curtain wall facade panels & frame systems', '2025-03-12'),
      (4, 'Labor', 1500000.00, 'Full site general contracting & construction labor', '2026-01-20'),
      (4, 'Equipment', 600000.00, 'Tower crane hire, scaffolding rentals, utilities', '2024-06-15'),
      (4, 'Permits', 30000.00, 'Environmental clearance and zoning compliance fee', '2024-02-20')
    `);

    // Seed Tasks
    await db.run(`
      INSERT INTO tasks (project_id, title, description, assigned_to_user_id, status, priority, due_date) VALUES
      (1, 'Clear & Excavate Site', 'Clear remaining tree root systems and grade subgrade for foundation placement.', 2, 'Completed', 'High', '2026-02-10'),
      (1, 'Pour Foundation Footers', 'Pour main structural footers and reinforce with grade 60 steel rebar.', 2, 'In Progress', 'High', '2026-05-30'),
      (1, 'Erect Structural Steel Frame', 'Begin welding columns and main steel frame structures for floors 1 to 5.', 2, 'Todo', 'High', '2026-08-15'),
      (1, 'HVAC Rough-In Layout', 'Draft and execute HVAC duct placements and core holes across apartment levels.', 3, 'Todo', 'Medium', '2026-11-20'),
      (2, 'Cable Anchor Structural Test', 'Conduct non-destructive testing on concrete cable anchorage brackets.', 4, 'Completed', 'High', '2025-11-05'),
      (2, 'Inspect Bay Pier Foundations', 'Scuba survey of bridge support columns in bay area to check for scour.', 4, 'In Progress', 'High', '2026-06-15'),
      (2, 'Repave Bridge Deck Segments', 'Mill deteriorated concrete and overlay with high-durability polymer concrete.', 2, 'Todo', 'Medium', '2026-09-30'),
      (3, 'Finalize Architectural Blueprints', 'Complete the final rev of wood joist layout and solar routing systems.', 3, 'In Progress', 'High', '2026-08-10'),
      (3, 'Obtain Environmental Permits', 'Submit storm runoff plan and energy efficiency certificate to city hall.', 1, 'Todo', 'Medium', '2026-09-01'),
      (5, 'Resolve Utility Rights-of-Way', 'Negotiate gas and power line relocations with utility providers.', 1, 'Todo', 'Low', '2026-12-10')
    `);

    // Seed Daily Logs
    await db.run(`
      INSERT INTO daily_logs (project_id, date, created_by_user_id, weather, work_done, issues_faced, safety_status) VALUES
      (1, '2026-05-24', 1, 'Sunny, 72°F', 'Completed rebar reinforcing grid for Section A foundation. Concrete trucks scheduled for tomorrow.', 'Minor delivery delay of lumber materials, resolved.', 'Good'),
      (1, '2026-05-25', 1, 'Rainy, 65°F', 'Pumped out accumulated rainwater in excavation pit. Monitored slope stability around soil walls.', 'Heavy rains delayed concrete pour by 24 hours.', 'Good'),
      (2, '2026-05-22', 4, 'Windy & Foggy, 55°F', 'Completed testing of anchor span cables 12 through 18. Anchor strength exceeds specs by 12%.', 'High winds caused safety delay on high-level scaffolding for 2 hours.', 'Good'),
      (2, '2026-05-23', 2, 'Clear, 60°F', 'General deck cleaning and prep work for localized polymer concrete patches.', 'None.', 'Good')
    `);

    console.log('Database seeded successfully!');
  }
}
