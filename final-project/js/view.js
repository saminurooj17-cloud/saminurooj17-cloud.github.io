// View: builds and updates the page. It reads data passed in by the controller
// and never changes the model itself.

import { COURSE_COLORS, FOCUS_PRESETS, isGoalComplete } from "./model.js";
import {
  addDays,
  formatDue,
  formatShortDate,
  formatTime,
  formatToday,
  greeting,
  initials,
  isSameDay,
  plural,
  startOfDay,
  toDateKey,
  toLocalInputValue,
} from "./utils.js";

const $ = (selector) => document.querySelector(selector);

// Creates an element with properties and children in one call.
export function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  Object.entries(props).forEach(([key, value]) => {
    if (value === undefined || value === null || value === false) return;
    if (key === "className") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key === "dataset") Object.assign(node.dataset, value);
    else if (key === "style") Object.assign(node.style, value);
    else if (key in node && !key.includes("-")) node[key] = value;
    else node.setAttribute(key, value === true ? "" : value);
  });
  [children].flat().forEach((child) => {
    if (child === null || child === undefined || child === false) return;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  });
  return node;
}

const PAGE_TITLES = {
  overview: ["Overview", "Your week at a glance"],
  courses: ["Courses", "Keep class details, schedules and notes together."],
  calendar: ["Calendar", "See your deadlines in the context of the month."],
  study: ["Study tools", "Build a focus rhythm you can actually keep."],
  profile: ["Your profile", "Personalize the details behind your workspace."],
};

export const ROUTES = Object.keys(PAGE_TITLES);

// ---------- Screens and shell ----------

export function showScreen(signedIn) {
  $("#signup-screen").hidden = signedIn;
  $("#app-screen").hidden = !signedIn;
}

export function renderShell({ route, user, courses, now, alertCount }) {
  ROUTES.forEach((name) => {
    $(`#view-${name}`).hidden = name !== route;
  });

  document.querySelectorAll("[data-route]").forEach((link) => {
    if (link.dataset.route === route) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });

  const [title, subtitle] = PAGE_TITLES[route];
  $("#breadcrumb").textContent = title;
  $("#today-label").textContent = formatToday(now);
  $("#page-title").textContent = route === "overview" ? greeting(now, user.name) : title;
  $("#page-subtitle").textContent = subtitle;

  const details = [user.program, user.school].filter(Boolean).join(" · ");
  $("#profile-initials").textContent = initials(user.name);
  $("#profile-name").textContent = user.name;
  $("#profile-details").textContent = details;
  $("#profile-details").hidden = !details;
  $("#profile-card").setAttribute(
    "aria-label",
    `Profile: ${user.name}${details ? `, ${details}` : ""}`,
  );

  const alertsLink = $("#alerts-link");
  alertsLink.setAttribute("aria-label", `Planner alerts (${alertCount})`);
  $("#alerts-dot").hidden = alertCount === 0;

  const assignmentButtonLabel = courses.length ? "+ New assignment" : "Add a course first";
  $("#new-assignment-btn").textContent = assignmentButtonLabel;
  $("#add-assignment-inline").textContent = courses.length
    ? "Add assignment"
    : "Add a course first";

  renderSidebarCourses(courses);
}

function renderSidebarCourses(courses) {
  const list = $("#sidebar-courses");
  if (!courses.length) {
    list.replaceChildren(
      el(
        "li",
        {},
        el("button", {
          type: "button",
          className: "sidebar__add",
          dataset: { action: "add-course" },
          text: "+ Add your first course",
        }),
      ),
    );
    return;
  }
  list.replaceChildren(
    ...courses.map((course) =>
      el("li", {}, [
        el("a", { href: `#courses`, className: "sidebar__course" }, [
          el("span", {
            className: "dot",
            style: { backgroundColor: COURSE_COLORS[course.color].hex },
            "aria-hidden": "true",
          }),
          el("span", { className: "truncate", text: course.code }),
        ]),
      ]),
    ),
  );
}

export function renderPageAction(route) {
  const slot = $("#page-action");
  if (route === "courses") {
    slot.replaceChildren(
      el("button", {
        type: "button",
        className: "btn btn--coral",
        dataset: { action: "add-course" },
        text: "+ Add course",
      }),
    );
  } else if (route === "study") {
    slot.replaceChildren(
      el("button", {
        type: "button",
        className: "btn btn--coral",
        dataset: { action: "add-goal" },
        text: "+ New goal",
      }),
    );
  } else {
    slot.replaceChildren();
  }
}

export function setMenuOpen(open) {
  $("#sidebar").classList.toggle("is-open", open);
  const toggle = $("#menu-toggle");
  toggle.setAttribute("aria-expanded", String(open));
  toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
}

export function showAppError(message) {
  const banner = $("#app-error");
  banner.textContent = message;
  banner.hidden = !message;
}

// ---------- Overview ----------

function metricCard({ label, value, note, tone }) {
  return el("article", { className: `metric metric--${tone}` }, [
    el("span", { className: "metric__label", text: label }),
    el("strong", { className: "metric__value", text: value }),
    el("span", { className: "metric__note", text: note }),
  ]);
}

export function renderOverview({
  now,
  user,
  courses,
  overdue,
  reminders,
  week,
  visible,
  filter,
  courseFilter,
  outlook,
  goals,
}) {
  $("#metrics").replaceChildren(
    metricCard({
      label: "Overdue",
      value: String(overdue.length),
      note: overdue.length ? "Past their deadlines" : "Nothing past due",
      tone: "coral",
    }),
    metricCard({
      label: "Active courses",
      value: String(courses.length),
      note: courses.length ? "In your workspace" : "Add your first course",
      tone: "sage",
    }),
    metricCard({
      label: "Done this week",
      value: week.total ? `${week.percent}%` : "—",
      note: week.total ? `${week.done} of ${week.total} due this week` : "Nothing due this week",
      tone: "blue",
    }),
  );

  renderAlerts(overdue, reminders, now);
  renderFilters(filter, courseFilter, courses);
  renderAssignmentList(visible, { now, filter, user, courses });
  renderOutlook(outlook, now);
  renderGoalSummaries(
    $("#overview-goals"),
    goals.slice(0, 3),
    "No goals yet. Create one to make your study time visible.",
  );
}

function renderAlerts(overdue, reminders, now) {
  const slot = $("#alerts");
  if (!overdue.length && !reminders.length) {
    slot.replaceChildren();
    return;
  }
  const summary = [
    overdue.length ? `${overdue.length} overdue` : "",
    reminders.length ? plural(reminders.length, "active reminder") : "",
  ]
    .filter(Boolean)
    .join(" · ");

  slot.replaceChildren(
    el(
      "section",
      {
        id: "planner-alerts",
        className: "alert-box",
        "aria-labelledby": "alerts-title",
        tabIndex: -1,
      },
      [
        el("span", { className: "alert-box__icon", "aria-hidden": "true", text: "!" }),
        el("div", {}, [
          el("h2", { id: "alerts-title", className: "alert-box__title", text: "Planner alerts" }),
          el("p", { text: summary }),
          overdue.length
            ? el("button", {
                type: "button",
                className: "text-btn",
                dataset: { action: "show-overdue" },
                text: "View overdue assignments",
              })
            : null,
          reminders.length
            ? el(
                "ul",
                {},
                reminders.map((assignment) =>
                  el(
                    "li",
                    {},
                    el("button", {
                      type: "button",
                      className: "text-btn",
                      dataset: { action: "edit-assignment", id: assignment.id },
                      text: `${assignment.title} · ${formatDue(assignment.dueAt, now)}`,
                    }),
                  ),
                ),
              )
            : null,
        ]),
      ],
    ),
  );
}

const STATUS_FILTERS = [
  ["upcoming", "Upcoming"],
  ["overdue", "Overdue"],
  ["open", "All open"],
  ["complete", "Completed"],
];

function renderFilters(filter, courseFilter, courses) {
  $("#status-filters").replaceChildren(
    ...STATUS_FILTERS.map(([value, label]) =>
      el("button", {
        type: "button",
        className: "chip",
        "aria-pressed": String(filter === value),
        dataset: { filter: value },
        text: label,
      }),
    ),
  );
  const select = $("#course-filter");
  select.replaceChildren(
    el("option", { value: "", text: "All courses" }),
    ...courses.map((course) => el("option", { value: course.id, text: course.code })),
  );
  select.value = courses.some((course) => course.id === courseFilter) ? courseFilter : "";
  select.closest("label").hidden = courses.length < 2;
}

function renderAssignmentList(assignments, { now, filter, user, courses }) {
  const list = $("#assignment-list");
  if (!assignments.length) {
    const firstName = user.name.split(" ")[0];
    const titles = {
      upcoming: `No upcoming work, ${firstName}.`,
      overdue: "No overdue work",
      open: "No open assignments",
      complete: "No completed work yet",
    };
    list.replaceChildren(
      el("li", { className: "empty" }, [
        el("h3", { text: titles[filter] }),
        el("p", {
          text: courses.length
            ? "Assignments in this category will appear here."
            : "Start by adding a course, then create your first assignment.",
        }),
      ]),
    );
    return;
  }
  list.replaceChildren(...assignments.map((assignment) => assignmentRow(assignment, now)));
}

function assignmentRow(assignment, now) {
  const course = assignment.course;
  const overdue = !assignment.complete && Date.parse(assignment.dueAt) < now;
  return el("li", { className: `assignment${assignment.complete ? " is-complete" : ""}` }, [
    el("button", {
      type: "button",
      className: "check",
      "aria-pressed": String(assignment.complete),
      "aria-label": `${assignment.complete ? "Mark as not done" : "Mark as done"}: ${assignment.title}`,
      dataset: { action: "toggle-assignment", id: assignment.id },
    }),
    el(
      "button",
      {
        type: "button",
        className: "assignment__body",
        dataset: { action: "edit-assignment", id: assignment.id },
      },
      [
        el("strong", { text: assignment.title }),
        el("span", { className: "assignment__course" }, [
          el("span", {
            className: "dot",
            style: { backgroundColor: COURSE_COLORS[course.color].hex },
            "aria-hidden": "true",
          }),
          course.code,
        ]),
      ],
    ),
    el("span", {
      className: `priority priority--${assignment.priority}`,
      text: assignment.priority,
    }),
    el("span", {
      className: `assignment__due${overdue ? " is-overdue" : ""}`,
      text: formatDue(assignment.dueAt, now),
    }),
  ]);
}

function renderOutlook(days, now) {
  const max = Math.max(1, ...days.map((day) => day.count));
  $("#weekly-outlook").replaceChildren(
    ...days.map(({ date, count }) =>
      el("li", { className: `outlook__day${isSameDay(date, now) ? " is-today" : ""}` }, [
        el("time", {
          dateTime: toDateKey(date),
          text: `${date.toLocaleDateString("en-US", { weekday: "short" })} ${date.getDate()}`,
        }),
        el("span", { text: `${count} due` }),
        el(
          "span",
          { className: "bar", "aria-hidden": "true" },
          el("span", { style: { width: `${(count / max) * 100}%` } }),
        ),
      ]),
    ),
  );
}

function goalProgress(goal) {
  const percent = Math.min(100, Math.round((goal.completedMinutes / goal.targetMinutes) * 100));
  return el("div", { className: "goal-progress" }, [
    el("div", { className: "goal-progress__labels" }, [
      el("span", { text: `${goal.completedMinutes} of ${goal.targetMinutes} min` }),
      el("span", { text: `${percent}%` }),
    ]),
    el(
      "div",
      {
        className: "progress",
        role: "progressbar",
        "aria-valuenow": String(percent),
        "aria-valuemin": "0",
        "aria-valuemax": "100",
        "aria-label": `${goal.title} progress`,
      },
      el("span", { style: { width: `${percent}%` } }),
    ),
  ]);
}

function renderGoalSummaries(container, goals, emptyText) {
  if (!goals.length) {
    container.replaceChildren(el("p", { className: "empty-note", text: emptyText }));
    return;
  }
  container.replaceChildren(
    ...goals.map((goal) =>
      el("div", { className: "goal-summary" }, [
        el("h3", { text: goal.title }),
        goalProgress(goal),
      ]),
    ),
  );
}

// ---------- Courses ----------

export function renderCourses(courses, openCounts) {
  const grid = $("#course-grid");
  if (!courses.length) {
    grid.replaceChildren(
      el("div", { className: "empty empty--boxed" }, [
        el("h2", { text: "Your course shelf is empty" }),
        el("p", { text: "Add a course to connect class notes, locations and assignments." }),
        el("button", {
          type: "button",
          className: "btn btn--coral",
          dataset: { action: "add-course" },
          text: "Add your first course",
        }),
      ]),
    );
    return;
  }

  grid.replaceChildren(
    ...courses.map((course) => {
      const details = [
        ["Schedule", course.schedule],
        ["Location", course.location],
        ["Instructor", course.instructor],
      ].filter(([, value]) => value);
      const open = openCounts[course.id];

      return el("article", { className: "course-card" }, [
        el("div", {
          className: "course-card__stripe",
          style: { backgroundColor: COURSE_COLORS[course.color].hex },
        }),
        el("div", { className: "course-card__body" }, [
          el("div", { className: "course-card__head" }, [
            el("div", {}, [
              el("p", { className: "course-card__code", text: course.code }),
              el("h2", { text: course.name }),
            ]),
            el("button", {
              type: "button",
              className: "icon-btn",
              "aria-label": `Edit ${course.name}`,
              dataset: { action: "edit-course", id: course.id },
              text: "✎",
            }),
          ]),
          details.length
            ? el(
                "dl",
                { className: "course-card__details" },
                details.flatMap(([label, value]) => [
                  el("dt", { text: label }),
                  el("dd", { text: value }),
                ]),
              )
            : el("button", {
                type: "button",
                className: "text-btn",
                dataset: { action: "edit-course", id: course.id },
                text: "+ Add class details",
              }),
          course.notes ? el("p", { className: "course-card__notes", text: course.notes }) : null,
          el("div", { className: "course-card__foot" }, [
            el("a", {
              href: "#overview",
              className: "text-link",
              dataset: { action: "filter-course", id: course.id },
              text: open ? `${plural(open, "open assignment")}` : "No open assignments",
            }),
          ]),
        ]),
      ]);
    }),
  );
}

// ---------- Calendar ----------

export function renderCalendar({
  month,
  now,
  selectedKey,
  focusKey,
  assignments,
  holidays,
  holidayStatus,
  hasCourses,
}) {
  const monthLabel = month.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  $("#month-label").textContent = monthLabel;
  $("#today-btn").hidden =
    month.getMonth() === new Date(now).getMonth() &&
    month.getFullYear() === new Date(now).getFullYear();

  const grid = $("#calendar-grid");
  grid.setAttribute("aria-label", `${monthLabel} days`);
  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const blanks = Array.from({ length: month.getDay() }, () =>
    el("span", { className: "calendar__blank", "aria-hidden": "true" }),
  );

  const holidayByDay = new Map(holidays.map((holiday) => [holiday.date, holiday.name]));
  const days = Array.from({ length: daysInMonth }, (_, index) => {
    const date = new Date(month.getFullYear(), month.getMonth(), index + 1);
    const key = toDateKey(date);
    const due = assignments.filter((assignment) => toDateKey(assignment.dueAt) === key);
    const holiday = holidayByDay.get(key);
    const labelParts = [
      date.toLocaleDateString("en-US", { month: "long", day: "numeric" }),
      plural(due.length, "assignment") + " due",
    ];
    if (holiday) labelParts.push(holiday);

    return el(
      "button",
      {
        type: "button",
        className: `calendar__day${isSameDay(date, now) ? " is-today" : ""}${key === selectedKey ? " is-selected" : ""}`,
        dataset: { day: key },
        tabIndex: key === focusKey ? 0 : -1,
        "aria-pressed": String(key === selectedKey),
        "aria-label": labelParts.join(", "),
        "aria-current": isSameDay(date, now) ? "date" : null,
      },
      [
        el("span", { className: "calendar__num", text: String(index + 1) }),
        holiday
          ? el("span", { className: "calendar__holiday", text: holiday, "aria-hidden": "true" })
          : null,
        el("span", { className: "calendar__dots", "aria-hidden": "true" }, [
          ...due.slice(0, 3).map((assignment) =>
            el("span", {
              className: "dot",
              style: { backgroundColor: COURSE_COLORS[assignment.course.color].hex },
            }),
          ),
          due.length > 3
            ? el("span", { className: "calendar__more", text: `+${due.length - 3}` })
            : null,
        ]),
        el("span", { className: "calendar__titles", "aria-hidden": "true" }, [
          ...due.slice(0, 2).map((assignment) =>
            el("span", {
              style: { borderColor: COURSE_COLORS[assignment.course.color].hex },
              text: assignment.title,
            }),
          ),
          due.length > 2
            ? el("span", { className: "calendar__more", text: `+${due.length - 2} more` })
            : null,
        ]),
      ],
    );
  });
  grid.replaceChildren(...blanks, ...days);

  renderHolidayStatus(
    holidayStatus,
    holidays.filter((holiday) => holiday.date.startsWith(toDateKey(month).slice(0, 7))),
  );
  renderCalendarDeadlines({
    assignments,
    selectedKey,
    monthLabel,
    now,
    hasCourses,
    holidayName: selectedKey ? holidayByDay.get(selectedKey) : null,
  });
}

function renderHolidayStatus(status, monthHolidays) {
  const target = $("#holiday-status");
  if (status === "loading") target.replaceChildren("Loading US holidays…");
  else if (status === "error") {
    target.replaceChildren(
      "Couldn't load holidays. Your deadlines still work. ",
      el("button", {
        type: "button",
        className: "text-btn",
        dataset: { action: "retry-holidays" },
        text: "Try again",
      }),
    );
  } else if (monthHolidays.length) {
    target.replaceChildren(
      `US holidays this month: ${monthHolidays.map((holiday) => `${holiday.name} (${formatShortDate(`${holiday.date}T12:00`)})`).join(", ")}`,
    );
  } else target.replaceChildren("No US holidays this month.");
}

function renderCalendarDeadlines({
  assignments,
  selectedKey,
  monthLabel,
  now,
  hasCourses,
  holidayName,
}) {
  const container = $("#calendar-deadlines");
  const shown = selectedKey
    ? assignments.filter((assignment) => toDateKey(assignment.dueAt) === selectedKey)
    : assignments;
  const heading = selectedKey
    ? `Due ${formatToday(`${selectedKey}T12:00`)}`
    : `Deadlines in ${monthLabel}`;

  const children = [
    el("div", { className: "card__head card__head--plain" }, [
      el("h3", { text: heading }),
      selectedKey
        ? el("button", {
            type: "button",
            className: "text-btn",
            dataset: { action: "clear-day" },
            text: "Show whole month",
          })
        : null,
    ]),
  ];
  if (holidayName) children.push(el("p", { className: "help", text: `Holiday: ${holidayName}` }));

  if (shown.length) {
    children.push(
      el(
        "ul",
        { className: "deadline-list" },
        shown.map((assignment) =>
          el(
            "li",
            {},
            el(
              "button",
              {
                type: "button",
                className: "deadline",
                dataset: { action: "edit-assignment", id: assignment.id },
              },
              [
                el("span", {}, [
                  el("strong", { text: assignment.title }),
                  ` · ${assignment.course.code}`,
                ]),
                el("time", {
                  dateTime: assignment.dueAt,
                  text: selectedKey
                    ? formatTime(assignment.dueAt)
                    : formatDue(assignment.dueAt, now),
                }),
              ],
            ),
          ),
        ),
      ),
    );
  } else {
    children.push(
      el("p", {
        className: "muted",
        text: selectedKey ? "Nothing due" : "No open assignments due this month.",
      }),
    );
    if (selectedKey) {
      children.push(
        el("button", {
          type: "button",
          className: "btn btn--coral",
          dataset: {
            action: hasCourses ? "add-assignment-on-day" : "add-course",
            day: selectedKey,
          },
          text: hasCourses ? "Add assignment for this day" : "Add a course first",
        }),
      );
    }
  }
  container.replaceChildren(...children);
}

export function focusCalendarDay(key) {
  document.querySelector(`[data-day="${key}"]`)?.focus();
}

// ---------- Study tools ----------

export function renderStudy({ goals, timer, time }) {
  $("#timer-presets").replaceChildren(
    ...FOCUS_PRESETS.map((minutes) =>
      el("button", {
        type: "button",
        className: "chip chip--light",
        "aria-pressed": String(timer.duration === minutes),
        disabled: timer.phase === "running" || timer.phase === "paused",
        dataset: { preset: String(minutes) },
        text: `${minutes} min`,
      }),
    ),
  );

  const openGoals = goals.filter((goal) => !isGoalComplete(goal));
  const select = $("#timer-goal");
  select.replaceChildren(
    el("option", { value: "", text: "No goal" }),
    ...openGoals.map((goal) => el("option", { value: goal.id, text: goal.title })),
  );
  select.value = openGoals.some((goal) => goal.id === timer.goalId) ? timer.goalId : "";
  select.disabled = timer.phase !== "ready";

  renderTimer(timer, time);

  const list = $("#goal-list");
  if (!goals.length) {
    list.replaceChildren(
      el("div", { className: "empty" }, [
        el("h3", { text: "No study goals yet" }),
        el("p", { text: "Set a time-based goal and use the focus timer to make progress." }),
      ]),
    );
    return;
  }
  list.replaceChildren(
    ...goals.map((goal) => {
      const complete = isGoalComplete(goal);
      return el("article", { className: "goal-card" }, [
        el("div", { className: "goal-card__head" }, [
          el("div", {}, [
            el("h3", { text: goal.title }),
            el("p", {
              className: "muted",
              text: `Target ${formatShortDate(`${goal.targetDate}T12:00`)}`,
            }),
          ]),
          el("button", {
            type: "button",
            className: "icon-btn",
            "aria-label": `Edit goal: ${goal.title}`,
            dataset: { action: "edit-goal", id: goal.id },
            text: "✎",
          }),
        ]),
        goalProgress(goal),
        complete
          ? el("p", { className: "goal-card__done", text: "Goal complete 🎉" })
          : el("button", {
              type: "button",
              className: "text-btn",
              dataset: { action: "log-manual", id: goal.id },
              text: "Log 25 min manually",
            }),
      ]);
    }),
  );
}

const TIMER_STATUS = {
  ready: "Ready when you are",
  running: "Stay with it",
  paused: "Paused",
  finished: "Session complete",
};

// Called every tick, so it only updates text, not the whole view.
export function renderTimer(timer, time) {
  const display = $("#timer-display");
  if (!display) return;
  display.textContent = time;
  $("#timer-status").textContent = TIMER_STATUS[timer.phase];
  const labels = {
    ready: "Start focus",
    running: "Pause",
    paused: "Resume",
    finished: "Start another",
  };
  $("#timer-toggle").textContent = labels[timer.phase];
  $("#timer-reset").hidden = timer.phase === "ready";
}

export function renderTimerChips(timer, time) {
  const active = timer.phase === "running" || timer.phase === "paused";
  document.querySelectorAll(".timer-chip-slot").forEach((slot) => {
    if (!active) {
      slot.replaceChildren();
      return;
    }
    slot.replaceChildren(
      el("div", { className: "timer-chip" }, [
        el(
          "a",
          {
            href: "#study",
            className: "timer-chip__time",
            "aria-label": `Focus timer: ${timer.phase === "paused" ? "paused, " : ""}${time} remaining. Open Study tools`,
          },
          time,
        ),
        el("button", {
          type: "button",
          className: "timer-chip__btn",
          dataset: { action: "timer-toggle" },
          text: timer.phase === "running" ? "Pause" : "Resume",
        }),
      ]),
    );
  });
}

export function setTimerMessage(message) {
  $("#timer-message").textContent = message;
}

// ---------- Profile ----------

export function renderProfile(user) {
  const form = $("#profile-form");
  form.elements.name.value = user.name;
  form.elements.school.value = user.school;
  form.elements.program.value = user.program;
}

// ---------- Dialogs and forms ----------

export function fillCourseForm(course) {
  const form = $("#course-form");
  form.reset();
  const colorSelect = form.elements.color;
  colorSelect.replaceChildren(
    ...Object.entries(COURSE_COLORS).map(([value, { label }]) =>
      el("option", { value, text: label }),
    ),
  );
  $("#course-dialog-title").textContent = course ? "Edit course" : "Add course";
  ["id", "name", "code", "instructor", "location", "schedule", "notes"].forEach((field) => {
    form.elements[field].value = course?.[field] ?? "";
  });
  colorSelect.value = course?.color ?? "coral";
  form.querySelector("[data-delete]").hidden = !course;
}

export function fillAssignmentForm(assignment, courses, defaultDay, now) {
  const form = $("#assignment-form");
  form.reset();
  $("#assignment-dialog-title").textContent = assignment ? "Edit assignment" : "New assignment";
  form.elements.courseId.replaceChildren(
    ...courses.map((course) =>
      el("option", { value: course.id, text: `${course.code} — ${course.name}` }),
    ),
  );

  let due = assignment?.dueAt;
  if (!due) {
    const base = defaultDay ? new Date(`${defaultDay}T23:59`) : addDays(startOfDay(now), 1);
    if (!defaultDay) base.setHours(23, 59);
    due = base.toISOString();
  }

  form.elements.id.value = assignment?.id ?? "";
  form.elements.title.value = assignment?.title ?? "";
  form.elements.courseId.value = assignment?.courseId ?? courses[0]?.id ?? "";
  form.elements.dueAt.value = toLocalInputValue(due);
  form.elements.priority.value = assignment?.priority ?? "medium";
  form.elements.reminderHours.value = String(assignment?.reminderHours ?? 24);
  form.elements.notes.value = assignment?.notes ?? "";
  form.querySelector("[data-delete]").hidden = !assignment;
}

export function fillGoalForm(goal, now) {
  const form = $("#goal-form");
  form.reset();
  $("#goal-dialog-title").textContent = goal ? "Edit study goal" : "New study goal";
  form.elements.id.value = goal?.id ?? "";
  form.elements.title.value = goal?.title ?? "";
  form.elements.targetMinutes.value = String(goal?.targetMinutes ?? 300);
  form.elements.targetDate.value = goal?.targetDate ?? toDateKey(addDays(now, 14));
  form.querySelector("[data-delete]").hidden = !goal;
}

// Shows a validation message and highlights the field it belongs to.
export function showFormError(form, message, fieldName) {
  form.querySelectorAll("[aria-invalid]").forEach((field) => field.removeAttribute("aria-invalid"));
  const errorBox = form.querySelector("[data-form-error]") ?? form.querySelector(".field-error");
  errorBox.textContent = message ?? "";
  if (!message) return;
  const field = fieldName ? form.elements[fieldName] : null;
  if (field) {
    field.setAttribute("aria-invalid", "true");
    if (errorBox.id) field.setAttribute("aria-errormessage", errorBox.id);
    field.focus();
  }
}

export function openConfirm({ title, copy, confirmLabel }) {
  $("#confirm-title").textContent = title;
  $("#confirm-copy").textContent = copy;
  $("#confirm-ok").textContent = confirmLabel;
  const dialog = $("#confirm-dialog");
  dialog.showModal();
  $("#confirm-cancel").focus();
}

// ---------- Toast ----------

let toastTimer;
export function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("is-visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("is-visible"), 4000);
}
