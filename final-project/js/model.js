// Model: owns all planner data, validates changes and saves to localStorage.
// Nothing in this file touches the page.

import { HOUR_MS, MINUTE_MS, addDays, startOfWeek } from "./utils.js";

const STORAGE_KEY = "syllab:planner:v1";

export const COURSE_COLORS = {
  coral: { label: "Coral", hex: "#ff6b4a" },
  sage: { label: "Sage", hex: "#88a584" },
  blue: { label: "Blue", hex: "#7994bf" },
  amber: { label: "Amber", hex: "#dda74e" },
  violet: { label: "Violet", hex: "#9b83b8" },
};

export const PRIORITIES = ["low", "medium", "high"];
export const FOCUS_PRESETS = [25, 45, 60];

function createTimer(duration = FOCUS_PRESETS[0], goalId = "") {
  return {
    duration,
    phase: "ready", // ready | running | paused | finished
    endsAt: null,
    remainingMs: duration * MINUTE_MS,
    goalId,
  };
}

function createEmptyState() {
  return {
    user: null,
    courses: [],
    assignments: [],
    goals: [],
    timer: createTimer(),
  };
}

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (!saved || typeof saved !== "object") return createEmptyState();
    return {
      ...createEmptyState(),
      ...saved,
      timer: { ...createTimer(), ...saved.timer },
    };
  } catch {
    // Storage is blocked or the saved data is unreadable: start fresh.
    return createEmptyState();
  }
}

let state = loadState();

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

function makeId() {
  if (window.crypto?.randomUUID) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function cleanText(value, maxLength) {
  return String(value ?? "")
    .trim()
    .slice(0, maxLength);
}

const success = (extra = {}) => ({ ok: true, ...extra });
const failure = (message, field) => ({ ok: false, message, field });

function saved(result) {
  return persist()
    ? result
    : failure("Your browser blocked saving. Changes will be lost when you close this tab.");
}

// ---------- User ----------

export function getUser() {
  return state.user;
}

export function createUser(name) {
  const cleanName = cleanText(name, 80);
  if (cleanName.length < 2) return failure("Enter at least 2 characters.", "name");
  state.user = { name: cleanName, school: "", program: "" };
  return saved(success());
}

export function updateProfile({ name, school, program }) {
  const cleanName = cleanText(name, 80);
  if (cleanName.length < 2) return failure("Enter at least 2 characters.", "name");
  state.user = {
    name: cleanName,
    school: cleanText(school, 120),
    program: cleanText(program, 120),
  };
  return saved(success());
}

export function resetWorkspace() {
  state = createEmptyState();
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing else to clean up.
  }
}

// ---------- Courses ----------

export function getCourses() {
  return [...state.courses];
}

export function getCourse(id) {
  return state.courses.find((course) => course.id === id);
}

export function saveCourse(input) {
  const name = cleanText(input.name, 100);
  const code = cleanText(input.code, 20).toUpperCase();
  if (!name) return failure("Enter a course name.", "name");
  if (!code) return failure("Enter a course code.", "code");

  const course = {
    id: input.id || makeId(),
    name,
    code,
    instructor: cleanText(input.instructor, 100),
    location: cleanText(input.location, 100),
    schedule: cleanText(input.schedule, 100),
    notes: cleanText(input.notes, 1000),
    color: input.color in COURSE_COLORS ? input.color : "coral",
  };

  if (input.id) {
    state.courses = state.courses.map((existing) => (existing.id === input.id ? course : existing));
  } else {
    state.courses.push(course);
  }
  return saved(success({ course }));
}

// Deleting a course also deletes its assignments.
export function deleteCourse(id) {
  state.courses = state.courses.filter((course) => course.id !== id);
  state.assignments = state.assignments.filter((assignment) => assignment.courseId !== id);
  return saved(success());
}

// ---------- Assignments ----------

export function getAssignments() {
  return [...state.assignments].sort(
    (first, second) => Date.parse(first.dueAt) - Date.parse(second.dueAt),
  );
}

export function getAssignment(id) {
  return state.assignments.find((assignment) => assignment.id === id);
}

export function saveAssignment(input) {
  const title = cleanText(input.title, 140);
  const due = new Date(input.dueAt);
  const reminderHours = Number(input.reminderHours);

  if (!title) return failure("Enter a title.", "title");
  if (!getCourse(input.courseId)) return failure("Choose a course.", "courseId");
  if (Number.isNaN(due.getTime())) return failure("Choose a due date and time.", "dueAt");
  if (!Number.isInteger(reminderHours) || reminderHours < 0 || reminderHours > 336) {
    return failure("Choose a reminder time.", "reminderHours");
  }

  const existing = input.id ? getAssignment(input.id) : null;
  const assignment = {
    id: input.id || makeId(),
    title,
    courseId: input.courseId,
    dueAt: due.toISOString(),
    priority: PRIORITIES.includes(input.priority) ? input.priority : "medium",
    reminderHours,
    notes: cleanText(input.notes, 1500),
    complete: existing ? existing.complete : false,
  };

  if (existing) {
    state.assignments = state.assignments.map((item) =>
      item.id === assignment.id ? assignment : item,
    );
  } else {
    state.assignments.push(assignment);
  }
  return saved(success({ assignment }));
}

export function setAssignmentComplete(id, complete) {
  state.assignments = state.assignments.map((assignment) =>
    assignment.id === id ? { ...assignment, complete } : assignment,
  );
  return saved(success());
}

export function deleteAssignment(id) {
  state.assignments = state.assignments.filter((assignment) => assignment.id !== id);
  return saved(success());
}

// ---------- Study goals ----------

export function getGoals() {
  return [...state.goals];
}

export function getGoal(id) {
  return state.goals.find((goal) => goal.id === id);
}

export function saveGoal(input) {
  const title = cleanText(input.title, 140);
  const targetMinutes = Number(input.targetMinutes);
  const targetDate = new Date(`${input.targetDate}T12:00:00`);

  if (!title) return failure("Enter a goal title.", "title");
  if (!Number.isInteger(targetMinutes) || targetMinutes < 5 || targetMinutes > 10000) {
    return failure("Enter between 5 and 10,000 minutes.", "targetMinutes");
  }
  if (Number.isNaN(targetDate.getTime())) return failure("Choose a target date.", "targetDate");

  const existing = input.id ? getGoal(input.id) : null;
  const goal = {
    id: input.id || makeId(),
    title,
    targetMinutes,
    targetDate: input.targetDate,
    completedMinutes: existing ? existing.completedMinutes : 0,
  };

  if (existing) {
    state.goals = state.goals.map((item) => (item.id === goal.id ? goal : item));
  } else {
    state.goals.push(goal);
  }
  return saved(success({ goal }));
}

export function deleteGoal(id) {
  state.goals = state.goals.filter((goal) => goal.id !== id);
  if (state.timer.goalId === id) state.timer.goalId = "";
  return saved(success());
}

export function addGoalMinutes(id, minutes) {
  const goal = getGoal(id);
  if (!goal) return failure("That goal no longer exists.");
  state.goals = state.goals.map((item) =>
    item.id === id ? { ...item, completedMinutes: item.completedMinutes + minutes } : item,
  );
  return saved(success({ goal: getGoal(id) }));
}

export function isGoalComplete(goal) {
  return goal.completedMinutes >= goal.targetMinutes;
}

// ---------- Focus timer ----------

export function getTimer() {
  return { ...state.timer };
}

export function setTimer(timer) {
  state.timer = { ...timer };
  persist();
}

export function newTimer(duration, goalId) {
  return createTimer(duration, goalId);
}

// ---------- Derived data (calculated, never stored) ----------

export function getOverdue(now) {
  return getAssignments().filter(
    (assignment) => !assignment.complete && Date.parse(assignment.dueAt) < now,
  );
}

export function getUpcoming(now) {
  return getAssignments().filter(
    (assignment) => !assignment.complete && Date.parse(assignment.dueAt) >= now,
  );
}

export function getReminders(now) {
  return getUpcoming(now).filter((assignment) => {
    const remaining = Date.parse(assignment.dueAt) - now;
    return assignment.reminderHours > 0 && remaining <= assignment.reminderHours * HOUR_MS;
  });
}

export function getWeekProgress(now) {
  const weekStart = startOfWeek(now).getTime();
  const weekEnd = addDays(weekStart, 7).getTime();
  const dueThisWeek = state.assignments.filter((assignment) => {
    const due = Date.parse(assignment.dueAt);
    return due >= weekStart && due < weekEnd;
  });
  const done = dueThisWeek.reduce((count, assignment) => count + (assignment.complete ? 1 : 0), 0);
  const total = dueThisWeek.length;
  return { total, done, percent: total ? Math.round((done / total) * 100) : 0 };
}

export function countOpenAssignments(courseId) {
  return state.assignments.filter(
    (assignment) => assignment.courseId === courseId && !assignment.complete,
  ).length;
}

export function getTotalFocusMinutes() {
  return state.goals.reduce((total, goal) => total + goal.completedMinutes, 0);
}
