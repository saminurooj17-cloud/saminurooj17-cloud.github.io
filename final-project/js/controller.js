// Controller: listens for user actions, updates the model, and asks the view to redraw.

import * as Model from "./model.js";
import * as View from "./view.js";
import { fetchHolidays } from "./api.js";
import { addDays, formatClock, startOfDay, toDateKey } from "./utils.js";

const DEFAULT_TITLE = document.title;

// Interface state that doesn't need saving (current page, filters, etc.).
const ui = {
  route: "overview",
  filter: "upcoming",
  courseFilter: "",
  calendarMonth: firstOfMonth(new Date()),
  selectedDay: null,
  focusDay: null,
  holidaysByYear: new Map(),
  holidayStatus: "idle", // idle | loading | ready | error
  holidayYear: null, // the year the status above belongs to
  confirmAction: null,
  audio: null,
};

function firstOfMonth(date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

// Adds the full course object to each assignment so the view can show its code and color.
function withCourses(assignments) {
  return assignments
    .map((assignment) => ({ ...assignment, course: Model.getCourse(assignment.courseId) }))
    .filter((assignment) => assignment.course);
}

// ---------- Rendering ----------

function render() {
  const user = Model.getUser();
  View.showScreen(Boolean(user));
  if (!user) return;

  const now = Date.now();
  const courses = Model.getCourses();
  const overdue = withCourses(Model.getOverdue(now));
  const reminders = withCourses(Model.getReminders(now));

  View.renderShell({
    route: ui.route,
    user,
    courses,
    now,
    alertCount: overdue.length + reminders.length,
  });
  View.renderPageAction(ui.route);

  if (ui.route === "overview") renderOverview(now, user, courses, overdue, reminders);
  if (ui.route === "courses") {
    const openCounts = Object.fromEntries(
      courses.map((course) => [course.id, Model.countOpenAssignments(course.id)]),
    );
    View.renderCourses(courses, openCounts);
  }
  if (ui.route === "calendar") renderCalendar(now, courses);
  if (ui.route === "study")
    View.renderStudy({
      goals: Model.getGoals(),
      timer: Model.getTimer(),
      time: currentTimerText(),
    });
  if (ui.route === "profile") View.renderProfile(user);

  updateTimerDisplays();
}

function renderOverview(now, user, courses, overdue, reminders) {
  const all = withCourses(Model.getAssignments());
  const upcoming = withCourses(Model.getUpcoming(now));
  const byStatus = {
    upcoming,
    overdue,
    open: all.filter((assignment) => !assignment.complete),
    complete: all.filter((assignment) => assignment.complete),
  };
  if (!courses.some((course) => course.id === ui.courseFilter)) ui.courseFilter = "";
  const visible = byStatus[ui.filter].filter(
    (assignment) => !ui.courseFilter || assignment.courseId === ui.courseFilter,
  );

  const today = startOfDay(now);
  const outlook = Array.from({ length: 7 }, (_, index) => {
    const date = addDays(today, index);
    const key = toDateKey(date);
    const count = upcoming.filter((assignment) => toDateKey(assignment.dueAt) === key).length;
    return { date, count };
  });

  View.renderOverview({
    now,
    user,
    courses,
    overdue,
    reminders,
    week: Model.getWeekProgress(now),
    visible,
    filter: ui.filter,
    courseFilter: ui.courseFilter,
    outlook,
    goals: Model.getGoals(),
  });
}

function renderCalendar(now, courses) {
  const month = ui.calendarMonth;
  const monthKey = toDateKey(month).slice(0, 7);
  const assignments = withCourses(Model.getAssignments()).filter(
    (assignment) => !assignment.complete && toDateKey(assignment.dueAt).startsWith(monthKey),
  );
  if (!ui.focusDay || !ui.focusDay.startsWith(monthKey)) {
    ui.focusDay = toDateKey(now).startsWith(monthKey) ? toDateKey(now) : `${monthKey}-01`;
  }
  View.renderCalendar({
    month,
    now,
    selectedKey: ui.selectedDay,
    focusKey: ui.focusDay,
    assignments,
    holidays: ui.holidaysByYear.get(month.getFullYear()) ?? [],
    holidayStatus: holidayStatusFor(month.getFullYear()),
    hasCourses: courses.length > 0,
  });
  loadHolidays(month.getFullYear());
}

// ---------- Routing ----------

function readRoute() {
  const hash = window.location.hash.slice(1);
  return View.ROUTES.includes(hash) ? hash : "overview";
}

function handleRouteChange() {
  ui.route = readRoute();
  View.setMenuOpen(false);
  render();
  window.scrollTo(0, 0);
  document.getElementById("main").focus({ preventScroll: true });
}

// ---------- External data (holidays) ----------

function holidayStatusFor(year) {
  if (ui.holidaysByYear.has(year)) return "ready";
  return ui.holidayYear === year ? ui.holidayStatus : "loading";
}

// Fetches once per year. After a failure it waits for the user to press "Try again".
async function loadHolidays(year) {
  if (ui.holidaysByYear.has(year)) return;
  if (ui.holidayYear === year && ui.holidayStatus !== "idle") return;
  ui.holidayYear = year;
  ui.holidayStatus = "loading";
  if (ui.route === "calendar") renderCalendar(Date.now(), Model.getCourses());
  try {
    const holidays = await fetchHolidays(year);
    ui.holidaysByYear.set(year, holidays);
    ui.holidayStatus = "ready";
  } catch (error) {
    console.warn("Could not load holidays:", error.message);
    ui.holidayStatus = "error";
  }
  if (ui.route === "calendar") renderCalendar(Date.now(), Model.getCourses());
}

// ---------- Dialogs ----------

let lastOpener = null;

function openDialog(id) {
  lastOpener = document.activeElement;
  const dialog = document.getElementById(id);
  View.showFormError(dialog.querySelector("form"), "");
  dialog.showModal();
  dialog.querySelector("input:not([type=hidden]), select, textarea")?.focus();
}

function closeDialog(dialog) {
  dialog.close();
}

function openCourseDialog(courseId) {
  View.fillCourseForm(courseId ? Model.getCourse(courseId) : null);
  openDialog("course-dialog");
}

function openAssignmentDialog(assignmentId, day) {
  const courses = Model.getCourses();
  if (!courses.length) {
    openCourseDialog();
    return;
  }
  View.fillAssignmentForm(
    assignmentId ? Model.getAssignment(assignmentId) : null,
    courses,
    day,
    Date.now(),
  );
  openDialog("assignment-dialog");
}

function openGoalDialog(goalId) {
  View.fillGoalForm(goalId ? Model.getGoal(goalId) : null, Date.now());
  openDialog("goal-dialog");
}

function askToConfirm({ title, copy, confirmLabel = "Delete", onConfirm }) {
  ui.confirmAction = onConfirm;
  View.openConfirm({ title, copy, confirmLabel });
}

function formValues(form) {
  return Object.fromEntries(new FormData(form).entries());
}

function handleSaveResult(form, result, successMessage) {
  if (!result.ok) {
    View.showFormError(form, result.message, result.field);
    return false;
  }
  closeDialog(form.closest("dialog"));
  View.showToast(successMessage);
  render();
  return true;
}

// ---------- Focus timer ----------

function remainingMs(timer) {
  return timer.phase === "running" ? Math.max(0, timer.endsAt - Date.now()) : timer.remainingMs;
}

function currentTimerText() {
  return formatClock(remainingMs(Model.getTimer()));
}

function updateTimerDisplays() {
  const timer = Model.getTimer();
  const time = formatClock(remainingMs(timer));
  View.renderTimer(timer, time);
  View.renderTimerChips(timer, time);
  if (timer.phase === "running") document.title = `${time} — Syllab`;
  else if (timer.phase === "finished") document.title = "✓ Session complete — Syllab";
  else document.title = DEFAULT_TITLE;
}

function unlockAudio() {
  try {
    ui.audio ??= new AudioContext();
    if (ui.audio.state === "suspended") ui.audio.resume();
  } catch {
    // Sound is optional.
  }
}

function playChime() {
  if (!ui.audio) return;
  [
    [0, 523.25],
    [0.16, 659.25],
  ].forEach(([offset, frequency]) => {
    const start = ui.audio.currentTime + offset;
    const tone = ui.audio.createOscillator();
    const volume = ui.audio.createGain();
    tone.frequency.value = frequency;
    volume.gain.setValueAtTime(0, start);
    volume.gain.linearRampToValueAtTime(0.09, start + 0.03);
    volume.gain.exponentialRampToValueAtTime(0.001, start + 0.32);
    tone.connect(volume).connect(ui.audio.destination);
    tone.start(start);
    tone.stop(start + 0.34);
  });
}

function toggleTimer() {
  const timer = Model.getTimer();
  if (timer.phase === "running") {
    Model.setTimer({ ...timer, phase: "paused", endsAt: null, remainingMs: remainingMs(timer) });
  } else if (timer.phase === "ready" || timer.phase === "paused") {
    unlockAudio();
    if (
      timer.phase === "ready" &&
      "Notification" in window &&
      Notification.permission === "default"
    ) {
      Notification.requestPermission().catch(() => {});
    }
    View.setTimerMessage("");
    Model.setTimer({ ...timer, phase: "running", endsAt: Date.now() + timer.remainingMs });
  } else {
    Model.setTimer(Model.newTimer(timer.duration, timer.goalId));
    View.setTimerMessage("");
  }
  if (ui.route === "study") render();
  else updateTimerDisplays();
}

function finishSession(timer) {
  Model.setTimer({ ...timer, phase: "finished", endsAt: null, remainingMs: 0 });
  playChime();

  let message = "Session complete. Nice work.";
  if (timer.goalId) {
    const result = Model.addGoalMinutes(timer.goalId, timer.duration);
    if (result.ok) message = `Added ${timer.duration} minutes to "${result.goal.title}".`;
  }
  View.setTimerMessage(message);
  View.showToast(message);

  if ("Notification" in window && Notification.permission === "granted") {
    try {
      new Notification("Focus session complete — Syllab", { body: message });
    } catch {
      // Some browsers block notifications from pages.
    }
  }
  render();
}

function tick() {
  const timer = Model.getTimer();
  if (timer.phase !== "running") return;
  if (remainingMs(timer) === 0) finishSession(timer);
  else updateTimerDisplays();
}

// ---------- Calendar keyboard support ----------

const DAY_KEYS = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

function moveCalendarFocus(fromKey, offset) {
  const target = addDays(new Date(`${fromKey}T12:00`), offset);
  ui.focusDay = toDateKey(target);
  if (
    target.getMonth() !== ui.calendarMonth.getMonth() ||
    target.getFullYear() !== ui.calendarMonth.getFullYear()
  ) {
    ui.calendarMonth = firstOfMonth(target);
    ui.selectedDay = null;
    render();
  } else {
    document.querySelectorAll("[data-day]").forEach((button) => {
      button.tabIndex = button.dataset.day === ui.focusDay ? 0 : -1;
    });
  }
  View.focusCalendarDay(ui.focusDay);
}

function changeMonth(offset) {
  ui.calendarMonth = new Date(
    ui.calendarMonth.getFullYear(),
    ui.calendarMonth.getMonth() + offset,
    1,
  );
  ui.selectedDay = null;
  ui.focusDay = null;
  render();
}

// ---------- Click actions (event delegation) ----------

const actions = {
  "add-course": () => openCourseDialog(),
  "edit-course": (target) => openCourseDialog(target.dataset.id),
  "add-goal": () => openGoalDialog(),
  "edit-goal": (target) => openGoalDialog(target.dataset.id),
  "edit-assignment": (target) => openAssignmentDialog(target.dataset.id),
  "add-assignment-on-day": (target) => openAssignmentDialog(null, target.dataset.day),
  "toggle-assignment": (target) => {
    const assignment = Model.getAssignment(target.dataset.id);
    Model.setAssignmentComplete(assignment.id, !assignment.complete);
    View.showToast(assignment.complete ? "Assignment reopened." : "Assignment completed.");
    render();
    document
      .querySelector(`[data-action="toggle-assignment"][data-id="${assignment.id}"]`)
      ?.focus();
  },
  "show-overdue": () => {
    ui.filter = "overdue";
    ui.courseFilter = "";
    render();
    document.getElementById("assignment-section").focus();
  },
  "filter-course": (target) => {
    ui.filter = "open";
    ui.courseFilter = target.dataset.id;
  },
  "log-manual": (target) => {
    const result = Model.addGoalMinutes(target.dataset.id, 25);
    if (result.ok) View.showToast(`Logged 25 minutes to "${result.goal.title}".`);
    render();
  },
  "clear-day": () => {
    const day = ui.selectedDay;
    ui.selectedDay = null;
    render();
    View.focusCalendarDay(day);
  },
  "retry-holidays": () => {
    ui.holidayStatus = "idle";
    render();
  },
  "timer-toggle": () => toggleTimer(),
};

function handleDocumentClick(event) {
  const target = event.target.closest("[data-action]");
  if (!target) return;
  const action = actions[target.dataset.action];
  if (action) action(target);
}

// ---------- Setup ----------

function bindSignup() {
  const form = document.getElementById("signup-form");
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const result = Model.createUser(form.elements.name.value);
    if (!result.ok) {
      View.showFormError(form, result.message, "name");
      return;
    }
    form.reset();
    window.location.hash = "overview";
    ui.route = "overview";
    render();
    document.getElementById("main").focus();
  });
  form.elements.name.addEventListener("input", () => View.showFormError(form, ""));
}

function bindForms() {
  const courseForm = document.getElementById("course-form");
  courseForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const values = formValues(courseForm);
    handleSaveResult(
      courseForm,
      Model.saveCourse(values),
      values.id ? "Course updated." : "Course added.",
    );
  });

  const assignmentForm = document.getElementById("assignment-form");
  assignmentForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const values = formValues(assignmentForm);
    handleSaveResult(
      assignmentForm,
      Model.saveAssignment(values),
      values.id ? "Assignment updated." : "Assignment added.",
    );
  });

  const goalForm = document.getElementById("goal-form");
  goalForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const values = formValues(goalForm);
    handleSaveResult(
      goalForm,
      Model.saveGoal(values),
      values.id ? "Goal updated." : "Study goal added.",
    );
  });

  // Delete buttons inside the edit dialogs.
  courseForm.querySelector("[data-delete]").addEventListener("click", () => {
    const course = Model.getCourse(courseForm.elements.id.value);
    const count = Model.getAssignments().filter(
      (assignment) => assignment.courseId === course.id,
    ).length;
    askToConfirm({
      title: `Delete ${course.code}?`,
      copy: count
        ? `Its ${count === 1 ? "1 assignment" : `${count} assignments`} will also be deleted. This can't be undone.`
        : "This course will be permanently deleted. It has no assignments.",
      onConfirm: () => {
        Model.deleteCourse(course.id);
        closeDialog(document.getElementById("course-dialog"));
        View.showToast("Course deleted.");
      },
    });
  });

  assignmentForm.querySelector("[data-delete]").addEventListener("click", () => {
    const assignment = Model.getAssignment(assignmentForm.elements.id.value);
    askToConfirm({
      title: `Delete "${assignment.title}"?`,
      copy: "This assignment will be permanently deleted.",
      onConfirm: () => {
        Model.deleteAssignment(assignment.id);
        closeDialog(document.getElementById("assignment-dialog"));
        View.showToast("Assignment deleted.");
      },
    });
  });

  goalForm.querySelector("[data-delete]").addEventListener("click", () => {
    const goal = Model.getGoal(goalForm.elements.id.value);
    askToConfirm({
      title: `Delete "${goal.title}"?`,
      copy: "This goal and its progress will be permanently deleted.",
      onConfirm: () => {
        Model.deleteGoal(goal.id);
        closeDialog(document.getElementById("goal-dialog"));
        View.showToast("Goal deleted.");
      },
    });
  });

  document.querySelectorAll("dialog").forEach((dialog) => {
    dialog.addEventListener("click", (event) => {
      if (event.target.closest("[data-close]")) closeDialog(dialog);
    });
    dialog.addEventListener("close", () => {
      if (dialog.id !== "confirm-dialog" && lastOpener?.isConnected) lastOpener.focus();
    });
  });

  const confirmDialog = document.getElementById("confirm-dialog");
  document.getElementById("confirm-cancel").addEventListener("click", () => confirmDialog.close());
  document.getElementById("confirm-ok").addEventListener("click", () => {
    const action = ui.confirmAction;
    ui.confirmAction = null;
    confirmDialog.close();
    action?.();
    render();
  });

  const profileForm = document.getElementById("profile-form");
  profileForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const result = Model.updateProfile(formValues(profileForm));
    if (!result.ok) {
      View.showFormError(profileForm, result.message, result.field);
      return;
    }
    View.showFormError(profileForm, "");
    View.showToast("Profile updated.");
    render();
  });

  document.getElementById("reset-btn").addEventListener("click", () => {
    askToConfirm({
      title: "Reset your workspace?",
      copy: "This deletes all your courses, assignments and goals and can't be undone.",
      confirmLabel: "Reset",
      onConfirm: () => {
        Model.resetWorkspace();
        window.location.hash = "";
        View.showToast("Your workspace was reset.");
      },
    });
  });
}

function bindOverview() {
  document.getElementById("status-filters").addEventListener("click", (event) => {
    const button = event.target.closest("[data-filter]");
    if (!button) return;
    ui.filter = button.dataset.filter;
    render();
    document.querySelector(`[data-filter="${ui.filter}"]`)?.focus();
  });
  document.getElementById("course-filter").addEventListener("change", (event) => {
    ui.courseFilter = event.target.value;
    render();
    document.getElementById("course-filter").focus();
  });
  document
    .getElementById("new-assignment-btn")
    .addEventListener("click", () => openAssignmentDialog());
  document
    .getElementById("add-assignment-inline")
    .addEventListener("click", () => openAssignmentDialog());
  document.getElementById("alerts-link").addEventListener("click", () => {
    if (ui.route === "overview") {
      requestAnimationFrame(() => document.getElementById("planner-alerts")?.focus());
    }
  });
}

function bindCalendar() {
  document.getElementById("prev-month").addEventListener("click", () => changeMonth(-1));
  document.getElementById("next-month").addEventListener("click", () => changeMonth(1));
  document.getElementById("today-btn").addEventListener("click", () => {
    ui.calendarMonth = firstOfMonth(new Date());
    ui.selectedDay = null;
    ui.focusDay = null;
    render();
    document.getElementById("next-month").focus();
  });

  const grid = document.getElementById("calendar-grid");
  grid.addEventListener("click", (event) => {
    const day = event.target.closest("[data-day]");
    if (!day) return;
    ui.selectedDay = day.dataset.day;
    ui.focusDay = day.dataset.day;
    render();
    View.focusCalendarDay(ui.focusDay);
  });
  grid.addEventListener("keydown", (event) => {
    const day = event.target.closest("[data-day]");
    if (!day || !(event.key in DAY_KEYS)) return;
    event.preventDefault();
    moveCalendarFocus(day.dataset.day, DAY_KEYS[event.key]);
  });
}

function bindStudyTools() {
  document.getElementById("timer-toggle").addEventListener("click", toggleTimer);
  document.getElementById("timer-reset").addEventListener("click", () => {
    const timer = Model.getTimer();
    Model.setTimer(Model.newTimer(timer.duration, timer.goalId));
    View.setTimerMessage("");
    render();
  });
  document.getElementById("timer-presets").addEventListener("click", (event) => {
    const button = event.target.closest("[data-preset]");
    if (!button) return;
    const timer = Model.getTimer();
    Model.setTimer(Model.newTimer(Number(button.dataset.preset), timer.goalId));
    render();
    document.querySelector(`[data-preset="${button.dataset.preset}"]`)?.focus();
  });
  document.getElementById("timer-goal").addEventListener("change", (event) => {
    Model.setTimer({ ...Model.getTimer(), goalId: event.target.value });
  });
}

function bindNavigation() {
  window.addEventListener("hashchange", handleRouteChange);
  const toggle = document.getElementById("menu-toggle");
  toggle.addEventListener("click", () => {
    View.setMenuOpen(toggle.getAttribute("aria-expanded") !== "true");
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && toggle.getAttribute("aria-expanded") === "true") {
      View.setMenuOpen(false);
      toggle.focus();
    }
  });
}

function init() {
  ui.route = readRoute();
  bindSignup();
  bindForms();
  bindOverview();
  bindCalendar();
  bindStudyTools();
  bindNavigation();
  document.addEventListener("click", handleDocumentClick);

  // Keep the timer moving, and refresh deadline-based numbers every minute.
  setInterval(tick, 250);
  setInterval(() => {
    // Skip while the user is mid-task so a redraw never steals keyboard focus.
    const idle = [document.body, document.getElementById("main")].includes(document.activeElement);
    if (idle && !document.querySelector("dialog[open]")) render();
  }, 60 * 1000);

  render();
}

init();
