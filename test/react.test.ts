import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToString } from "react-dom/server";
import { DocumentEditor } from "../src/react";
import { DocumentStore } from "../src/store";
import { config, data } from "./fixtures";
test("a document renders from configuration alone", () => {
  const initial = { data, revision: 0 };
  const store = new DocumentStore(config, initial, {
    read: async () => initial,
    commit: async () => ({ snapshot: initial }),
    subscribe: () => () => {},
  });
  const html = renderToString(React.createElement(DocumentEditor, { store }));
  assert.match(html, /Example/);
  assert.match(html, /Person/);
  assert.match(html, /Task/);
  assert.match(html, /Status/);
  assert.doesNotMatch(html, /excellence|assessment|project/);
});

test("connections reuse field controls and suppress every mutation for visitors", () => {
  const initial = { data, revision: 0 };
  const store = new DocumentStore(config, initial, {
    read: async () => initial,
    commit: async () => {
      throw Error("A visitor must not write");
    },
    subscribe: () => () => {},
  });
  store.readOnly = () => true;
  const html = renderToString(
    React.createElement(DocumentEditor, {
      store,
      initialView: "connections",
      connections: {
        groupCollection: "person",
        memberField: "leads",
        goals: [
          {
            id: "g",
            label: "Goal",
            title: "A complete goal",
            projects: { p: "Primary" },
          },
        ],
      },
    }),
  );
  assert.match(html, /A complete goal/);
  assert.match(html, /Select Person/);
  assert.match(html, /status for Task/);
  assert.match(html, /aria-readonly="true"/);
  assert.match(
    html,
    /disabled=""[^>]*aria-label="status for Task"|aria-label="status for Task"[^>]*disabled=""/,
  );
  assert.doesNotMatch(
    html,
    /New task name|New person name|Remove person|Remove task/,
  );
});

test("connections expose creation and editing through the existing store", () => {
  const initial = { data, revision: 0 };
  const store = new DocumentStore(config, initial, {
    read: async () => initial,
    commit: async () => ({ snapshot: initial }),
    subscribe: () => () => {},
  });
  const html = renderToString(
    React.createElement(DocumentEditor, {
      store,
      initialView: "connections",
      connections: {
        groupCollection: "person",
        memberField: "leads",
        goals: [],
      },
    }),
  );
  assert.match(html, /aria-label="Add task"/);
  assert.doesNotMatch(html, /New task name/);
  assert.match(html, /aria-label="Add person"/);
  assert.match(html, /Options for Person/);
  assert.doesNotMatch(html.replace(/<!--.*?-->/g, ""), /Remove person/);
  assert.match(html, /status for Task/);
  assert.doesNotMatch(html, /excellence|assessment|project name/);
});

test("persisted goal contributions override static seeds, including an explicit None", async () => {
  const { connectionStrength } = await import("../src/connections");
  const goal = {
    id: "g",
    label: "Goal",
    title: "A full goal",
    projectField: "goal2027",
    projects: { p: "Primary" as const },
  };
  assert.equal(
    connectionStrength(goal, { id: "p", goal2027: "Unmapped" }),
    "Unmapped",
  );
  assert.equal(
    connectionStrength(goal, { id: "p", goal2027: "Supporting" }),
    "Supporting",
  );
  assert.equal(
    connectionStrength(goal, { id: "new", goal2027: "Primary" }),
    "Primary",
  );
  const nextConfig = structuredClone(config);
  nextConfig.collections.person.fields.goal2027 = {
    type: "choice",
    options: [
      { name: "Unmapped" },
      { name: "Primary" },
      { name: "Supporting" },
    ],
  };
  const initial = {
    data: { ...data, person: [{ ...data.person[0], goal2027: "Supporting" }] },
    revision: 0,
  };
  const store = new DocumentStore(nextConfig, initial, {
    read: async () => initial,
    commit: async () => ({ snapshot: initial }),
    subscribe: () => () => {},
  });
  store.readOnly = () => true;
  const html = renderToString(
    React.createElement(DocumentEditor, {
      store,
      initialView: "connections",
      connections: {
        groupCollection: "person",
        memberField: "leads",
        goals: [goal],
      },
    }),
  );
  assert.doesNotMatch(html, /Connect Goal to a person/);
  assert.doesNotMatch(html, /<select/);
  store.readOnly = () => false;
  const editableHtml = renderToString(
    React.createElement(DocumentEditor, {
      store,
      initialView: "connections",
      connections: {
        groupCollection: "person",
        memberField: "leads",
        goals: [goal],
      },
    }),
  );
  assert.match(editableHtml, /Connect Goal to a person/);
  assert.match(editableHtml, /Connect Person to a goal/);
  assert.doesNotMatch(editableHtml, /<select/);
  assert.doesNotMatch(html, /stroke-dasharray/);
});

test("goal selection orders primary projects first and ignores legacy enabling links", async () => {
  const { sortConnectionProjects, connectionStrength } =
    await import("../src/connections");
  const goal = {
    id: "g",
    label: "Goal",
    title: "Full goal",
    projectField: "goal",
  };
  const projects = [
    { id: "a", goal: "Supporting" },
    { id: "b", goal: "Enabling" },
    { id: "c", goal: "Primary" },
    { id: "d", goal: "Primary" },
  ];
  assert.deepEqual(
    sortConnectionProjects(projects, goal).map((p) => p.id),
    ["c", "d", "a", "b"],
  );
  assert.deepEqual(
    projects.map((p) => p.id),
    ["a", "b", "c", "d"],
  );
  assert.equal(connectionStrength(goal, projects[1]), "Unmapped");
});

test("a selected project's related entries follow status priority before unrelated entries", async () => {
  const { sortConnectionEntries } = await import("../src/connections");
  const options = {
    groupCollection: "project",
    memberField: "projects",
    entryOrder: {
      field: "status",
      values: ["Current focus", "Bad", "Improving", "Good"],
    },
    goals: [],
  };
  const rows = [
    {
      id: "dim",
      name: "A dim focus",
      status: "Current focus",
      projects: ["other"],
    },
    { id: "good", name: "Good", status: "Good", projects: ["p"] },
    { id: "unknown", name: "Unknown", status: "Not recorded", projects: ["p"] },
    {
      id: "improving",
      name: "Improving",
      status: "Improving",
      projects: ["p"],
    },
    { id: "bad", name: "Bad", status: "Bad", projects: ["p"] },
    { id: "focus", name: "Focus", status: "Current focus", projects: ["p"] },
  ];
  assert.deepEqual(
    sortConnectionEntries(rows, [], options, { type: "project", id: "p" }).map(
      (e) => e.id,
    ),
    ["focus", "bad", "improving", "good", "unknown", "dim"],
  );
  assert.equal(rows[0].id, "dim");
});

test("a focused goal promotes only primary-project entries, including shared entries", async () => {
  const { sortConnectionEntries, primaryGoalEntryIds } =
    await import("../src/connections");
  const options = {
    groupCollection: "project",
    memberField: "projects",
    entryOrder: {
      field: "status",
      values: ["Current focus", "Bad", "Improving", "Good"],
    },
    goals: [
      { id: "g", label: "Goal", title: "Goal", projectField: "strength" },
    ],
  };
  const projects = [
    { id: "p", strength: "Primary" },
    { id: "s", strength: "Supporting" },
    { id: "u", strength: "Unmapped" },
  ];
  const rows = [
    {
      id: "unrelated",
      name: "A unrelated",
      status: "Current focus",
      projects: ["u"],
    },
    {
      id: "support",
      name: "Support",
      status: "Current focus",
      projects: ["s"],
    },
    { id: "good", name: "Good", status: "Good", projects: ["p"] },
    { id: "shared", name: "Shared", status: "Bad", projects: ["p", "s"] },
    { id: "focus", name: "Focus", status: "Current focus", projects: ["p"] },
  ];
  assert.deepEqual(
    sortConnectionEntries(rows, projects, options, {
      type: "goal",
      id: "g",
    }).map((e) => e.id),
    ["focus", "shared", "good", "unrelated", "support"],
  );
  assert.deepEqual(
    [
      ...primaryGoalEntryIds(rows, projects, "projects", options.goals[0]),
    ].sort(),
    ["focus", "good", "shared"],
  );
  assert.equal(
    primaryGoalEntryIds(
      rows,
      projects.filter((p) => p.id !== "p"),
      "projects",
      options.goals[0],
    ).size,
    0,
  );
});

test("royal honors follow only that person's royal roles and use their chosen title", async () => {
  const { royalHonors } = await import("../src/react");
  const options = {
    leadsField: "leads",
    membersField: "royalLeads",
    titleField: "royalTitle",
  };
  const entries = [
    { id: "a", name: "Listening", leads: ["p"], royalLeads: ["q"] },
    { id: "b", name: "Research", leads: ["p"], royalLeads: ["p", "q"] },
    { id: "c", name: "Writing", leads: ["p"], royalLeads: ["p"] },
  ];
  assert.deepEqual(
    royalHonors(
      entries,
      { id: "p", name: "Pat", royalTitle: "Princess" },
      options,
    ),
    ["Princess of Research", "Princess of Writing"],
  );
  assert.deepEqual(royalHonors(entries, { id: "p", name: "Pat" }, options), [
    "Sovereign of Research",
    "Sovereign of Writing",
  ]);
  assert.deepEqual(
    royalHonors(entries, { id: "n", name: "No roles" }, options),
    [],
  );
});

test("the personal royal line appears below the title only for the signed-in royal", async () => {
  const { demoSession } = await import("../src/session");
  const royalConfig = structuredClone(config);
  royalConfig.collections.person.kind = "person";
  royalConfig.collections.task.fields.royalLeads = {
    type: "many",
    of: "person",
  };
  royalConfig.collections.person.fields.royalTitle = {
    type: "text",
    default: "Sovereign",
  };
  const initial = {
    revision: 0,
    data: {
      person: [{ id: "p", name: "Pat", royalTitle: "Queen" }],
      task: [{ ...data.task[0], royalLeads: ["p"] }],
    },
  };
  const store = new DocumentStore(royalConfig, initial, {
    read: async () => initial,
    commit: async () => ({ snapshot: initial }),
    subscribe: () => () => {},
  });
  const props = {
    store,
    royalty: {
      leadsField: "leads",
      membersField: "royalLeads",
      titleField: "royalTitle",
    },
  };
  const html = renderToString(
    React.createElement(DocumentEditor, {
      ...props,
      session: demoSession("p"),
    }),
  );
  assert.match(html, /Your royal excellences/);
  assert.match(html, /Queen of Task/);
  assert.ok(html.indexOf("</h1>") < html.indexOf("Your royal excellences"));
  assert.ok(
    html.indexOf("Your royal excellences") < html.indexOf("Group document"),
  );
  assert.doesNotMatch(
    renderToString(React.createElement(DocumentEditor, props)),
    /Your royal excellences/,
  );
});

test("royal titles are mixed without replacement and stable across entry order and renames", async () => {
  const { royalAssignments, royalTitleList } = await import("../src/react");
  const options = {
    leadsField: "leads",
    membersField: "royalLeads",
    titleField: "royalTitle",
    titlesField: "royalTitles",
    titles: ["King", "Queen", "Princess"],
  };
  const person = {
    id: "p",
    name: "Pat",
    royalTitles: JSON.stringify([
      { title: "King", enabled: true },
      { title: "Queen", enabled: true },
      { title: "Princess", enabled: true },
      { title: "Duke", enabled: false },
    ]),
  };
  const entries = ["a", "b", "c"].map((id) => ({
    id,
    name: id,
    royalLeads: ["p"],
  }));
  const assigned = royalAssignments(entries, person, options);
  assert.equal(new Set(assigned.map((role) => role.title)).size, 3);
  assert.ok(assigned.every((role) => role.title !== "Duke"));
  const stable = (roles: typeof assigned) =>
    Object.fromEntries(roles.map((role) => [role.id, role.title]));
  assert.deepEqual(
    stable(assigned),
    stable(
      royalAssignments(
        [...entries].reverse().map((row) => ({ ...row, name: "Renamed" })),
        person,
        options,
      ),
    ),
  );
  const more = royalAssignments(
    [...entries, { id: "d", name: "d", royalLeads: ["p"] }],
    person,
    options,
  );
  assert.equal(new Set(more.map((role) => role.title)).size, 3);
  assert.equal(
    royalTitleList({ id: "p", name: "Pat", royalTitles: "invalid" }, options)
      .length,
    3,
  );
  assert.equal(
    royalTitleList(
      {
        id: "p",
        name: "Pat",
        royalTitles: '[{"title":"King","enabled":false}]',
      },
      options,
    ).filter((item) => item.enabled).length,
    3,
  );
  assert.deepEqual(
    royalTitleList(
      {
        ...person,
        royalTitles:
          '[{"title":" King ","enabled":true},{"title":"king","enabled":true}]',
      },
      options,
    ),
    [{ title: "King", enabled: true }],
  );
});

test("connection endpoints support both graph gaps and reject incompatible ports", async () => {
  const { connectionEnds } = await import("../src/connections");
  const goal = { type: "goal" as const, id: "g" },
    entry = { type: "entry" as const, id: "e" };
  const left = { type: "project" as const, id: "p", side: "goals" as const },
    right = { ...left, side: "entries" as const };
  assert.deepEqual(connectionEnds(goal, left), {
    kind: "goal",
    goalId: "g",
    projectId: "p",
  });
  assert.deepEqual(connectionEnds(left, goal), connectionEnds(goal, left));
  assert.deepEqual(connectionEnds(right, entry), {
    kind: "entry",
    entryId: "e",
    projectId: "p",
  });
  assert.deepEqual(connectionEnds(entry, right), connectionEnds(right, entry));
  assert.deepEqual(
    connectionEnds(entry, { type: "project", id: "p" }),
    connectionEnds(right, entry),
  );
  for (const [a, b] of [
    [goal, entry],
    [goal, right],
    [entry, left],
    [left, right],
    [entry, entry],
  ])
    assert.equal(connectionEnds(a, b), null);
});

test("royal honors use short entry names and retain full-name fallback and stable titles", async () => {
  const { royalAssignments, royalHonors } = await import("../src/react");
  const options = {
    leadsField: "leads",
    membersField: "royalLeads",
    titleField: "royalTitle",
    entryNameField: "shortName",
  };
  const person = { id: "p", name: "Ryan", royalTitle: "Prince" };
  const entries = [
    {
      id: "cozy",
      name: "Cozy syncs about shared values",
      shortName: "Coziness",
      royalLeads: ["p"],
    },
    { id: "other", name: "Convening", shortName: "", royalLeads: ["p"] },
  ];
  assert.deepEqual(royalHonors(entries, person, options), [
    "Prince of Coziness",
    "Prince of Convening",
  ]);
  assert.equal(
    royalAssignments(entries, person, options)[0].title,
    royalAssignments(
      entries.map((e) => ({ ...e, shortName: "Changed" })),
      person,
      options,
    )[0].title,
  );
});

test("connection descriptions are previews rather than extra compact-row fields and uncrowned control is available to visitors", () => {
  const next = structuredClone(config);
  next.collections.task.fields.description = { type: "longtext", default: "" };
  next.collections.task.fields.royalLeads = { type: "many", of: "person" };
  const initial = {
    revision: 0,
    data: {
      ...data,
      task: [
        {
          ...data.task[0],
          description: "The full definition\n\n- Preserved duty",
          royalLeads: [],
        },
      ],
    },
  };
  const store = new DocumentStore(next, initial, {
    read: async () => initial,
    commit: async () => ({ snapshot: initial }),
    subscribe: () => () => {},
  });
  store.readOnly = () => true;
  const html = renderToString(
    React.createElement(DocumentEditor, {
      store,
      initialView: "connections",
      connections: {
        groupCollection: "person",
        memberField: "leads",
        entryDescriptionField: "description",
        unassignedField: "royalLeads",
        unassignedLabel: "Uncrowned",
        goals: [],
      },
    }),
  );
  assert.match(html, /Uncrowned/);
  assert.match(html, /The full definition/);
  assert.doesNotMatch(html, /Preserved duty/);
  assert.doesNotMatch(html, /aria-label="description for/);
});

test("uncrowned entries use the standard status order without graph focus", async () => {
  const { sortConnectionEntries } = await import("../src/connections");
  const options = {
    groupCollection: "project",
    memberField: "projects",
    goals: [],
    entryOrder: {
      field: "assessment",
      values: ["Current focus", "Bad", "Improving", "Good"],
    },
  };
  const rows = [
    { id: "good", name: "A good", assessment: "Good", projects: [] },
    {
      id: "unknown",
      name: "A unknown",
      assessment: "Not recorded",
      projects: [],
    },
    {
      id: "improving",
      name: "X improving",
      assessment: "Improving",
      projects: [],
    },
    { id: "bad", name: "Y bad", assessment: "Bad", projects: [] },
    { id: "focus", name: "Z focus", assessment: "Current focus", projects: [] },
  ];
  assert.deepEqual(
    sortConnectionEntries(rows, [], options, null, true).map((e) => e.id),
    ["focus", "bad", "improving", "good", "unknown"],
  );
  assert.deepEqual(
    sortConnectionEntries(rows, [], options, null).map((e) => e.id),
    ["good", "unknown", "improving", "bad", "focus"],
  );
});

test("saved goal names and descriptions override seeds without changing mapping identity or order", async () => {
  const { connectionGoals, connectionStrength } =
    await import("../src/connections");
  const options = {
    groupCollection: "project",
    goalCollection: "goal",
    memberField: "projects",
    goals: [
      {
        id: "a",
        label: "Old A",
        title: "Old description",
        projectField: "a2027",
      },
      { id: "b", label: "B", title: "B description", projectField: "b2027" },
    ],
  };
  const goals = connectionGoals(options, {
    goal: [{ id: "a", name: "Renamed", description: "" }],
  });
  assert.deepEqual(
    goals.map((g) => g.id),
    ["a", "b"],
  );
  assert.equal(goals[0].label, "Renamed");
  assert.equal(goals[0].title, "");
  assert.equal(goals[1].title, "B description");
  assert.equal(
    connectionStrength(goals[0], {
      id: "p",
      name: "Project",
      a2027: "Primary",
    }),
    "Primary",
  );
});

test("goal text uses the existing inline editors for signed-in editors and static text for visitors", () => {
  const next = structuredClone(config);
  next.collections.goal = {
    fields: {
      name: { type: "text" },
      description: { type: "longtext", default: "" },
    },
  };
  const initial = {
    revision: 0,
    data: {
      ...data,
      goal: [
        { id: "g", name: "Trust", description: "A complete goal definition" },
      ],
    },
  };
  const store = new DocumentStore(next, initial, {
    read: async () => initial,
    commit: async () => ({ snapshot: initial }),
    subscribe: () => () => {},
  });
  const props = {
    store,
    initialView: "connections" as const,
    connections: {
      groupCollection: "person",
      goalCollection: "goal",
      memberField: "leads",
      goals: [{ id: "g", label: "Seed", title: "Seed definition" }],
    },
  };
  const editable = renderToString(React.createElement(DocumentEditor, props));
  assert.match(editable, /aria-label="goal name"/);
  assert.match(editable, /aria-label="goal description"/);
  store.readOnly = () => true;
  const visitor = renderToString(React.createElement(DocumentEditor, props));
  assert.match(visitor, /A complete goal definition/);
  assert.doesNotMatch(visitor, /aria-label="goal (name|description)"/);
});

test("category membership includes direct and initiative excellences without persisting derived links", async () => {
  const { connectionHierarchy, primaryGoalEntryIds, sortConnectionEntries } =
    await import("../src/connections");
  const options = {
    groupCollection: "category",
    memberField: "categories",
    children: {
      collection: "project",
      parentField: "categories",
      memberField: "projects",
    },
    goals: [{ id: "g", label: "Goal", title: "Goal", projectField: "impact" }],
    entryOrder: {
      field: "assessment",
      values: ["Current focus", "Bad", "Improving", "Good"],
    },
  };
  const data = {
    category: [
      { id: "primary", name: "Primary", impact: "Primary" },
      { id: "support", name: "Supporting", impact: "Supporting" },
    ],
    project: [
      { id: "p", name: "Initiative", categories: ["primary"] },
      { id: "s", name: "Supporting child", categories: ["support"] },
      { id: "u", name: "Unassigned", categories: [] },
    ],
    excellence: [
      {
        id: "direct",
        name: "Direct",
        categories: ["primary"],
        projects: [],
        assessment: "Good",
      },
      {
        id: "inherited",
        name: "Inherited",
        categories: [],
        projects: ["p"],
        assessment: "Bad",
      },
      {
        id: "shared",
        name: "Shared",
        categories: ["support"],
        projects: ["p"],
        assessment: "Current focus",
      },
      {
        id: "supporting",
        name: "Supporting only",
        categories: [],
        projects: ["s"],
        assessment: "Bad",
      },
      {
        id: "unassigned",
        name: "Unassigned",
        categories: [],
        projects: ["u"],
        assessment: "Bad",
      },
    ],
  };
  const before = structuredClone(data);
  const graph = connectionHierarchy(options, data, "excellence");
  assert.deepEqual(
    graph.entries.find((e) => e.id === "inherited")!.categories,
    ["child:p", "primary"],
  );
  assert.deepEqual(
    [
      ...primaryGoalEntryIds(
        graph.entries,
        graph.nodes,
        "categories",
        options.goals[0],
      ),
    ].sort(),
    ["direct", "inherited", "shared"],
  );
  assert.deepEqual(
    sortConnectionEntries(graph.entries, graph.nodes, options, {
      type: "project",
      id: "primary",
    })
      .slice(0, 3)
      .map((e) => e.id),
    ["shared", "inherited", "direct"],
  );
  assert.deepEqual(
    sortConnectionEntries(graph.entries, graph.nodes, options, {
      type: "project",
      id: "child:p",
    })
      .slice(0, 2)
      .map((e) => e.id),
    ["shared", "inherited"],
  );
  assert.deepEqual(data, before);
});
