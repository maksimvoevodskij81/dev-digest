import type { MasonEpicBoard } from "@devdigest/shared/contracts/mason";

/** The ABC-100 example of `board ABC-100 --json` (invented data), for tests. */
export const epicBoard: MasonEpicBoard = {
  "schema": "epic-board.v1",
  "at": "2026-12-28T09:00:00.000Z",
  "jiraBase": "https://acme.example.net",
  "epic": {
    "key": "ABC-100",
    "title": "Orders in many currencies",
    "stage": "done",
    "running": false,
    "parked": null,
    "closed": null,
    "items": [],
    "costUsd": 2.4
  },
  "plan": {
    "status": "approved",
    "version": 2,
    "createdAt": "2026-12-26T10:00:00.000Z",
    "approvedAt": "2026-12-26T10:20:00.000Z",
    "error": null
  },
  "childrenAsOf": "2026-12-26T09:55:00.000Z",
  "totals": {
    "tickets": 6,
    "merged": 1,
    "costUsd": 14.7,
    "costUnknown": []
  },
  "problems": [],
  "cards": [
    {
      "key": "ABC-101",
      "title": "Add currency to the shared model",
      "type": "Task",
      "inPlan": true,
      "repos": [
        "acme-lib"
      ],
      "jiraStatus": {
        "value": "Testing",
        "asOf": "2026-12-26T09:55:00.000Z"
      },
      "column": "done",
      "why": "done",
      "text": null,
      "stage": "done",
      "running": false,
      "merged": true,
      "flags": [],
      "waitsFor": [],
      "items": [],
      "quietItems": 1,
      "children": [
        {
          "id": "c1",
          "repo": "acme-lib",
          "status": "done",
          "pr": {
            "number": 12,
            "url": "https://github.com/acme/acme-lib/pull/12",
            "state": "merged",
            "asOf": null,
            "ci": "green",
            "ciAsOf": "2026-12-26T14:00:00.000Z"
          }
        }
      ],
      "costUsd": 4.1,
      "comments": null,
      "problems": []
    },
    {
      "key": "ABC-102",
      "title": "Orders API returns the currency",
      "type": "Story",
      "inPlan": true,
      "repos": [
        "acme-api"
      ],
      "jiraStatus": {
        "value": "In Progress",
        "asOf": "2026-12-26T15:00:00.000Z"
      },
      "column": "pr_open",
      "why": "pr",
      "text": null,
      "stage": "gate",
      "running": false,
      "merged": false,
      "flags": [],
      "waitsFor": [
        {
          "kind": "ticket",
          "key": "ABC-101",
          "type": "package",
          "state": "publish_unknown"
        }
      ],
      "items": [],
      "quietItems": 0,
      "children": [
        {
          "id": "c1",
          "repo": "acme-api",
          "status": "pr_open",
          "pr": {
            "number": 41,
            "url": "https://github.com/acme/acme-api/pull/41",
            "state": "open",
            "asOf": "2026-12-28T08:40:00.000Z",
            "ci": "green",
            "ciAsOf": "2026-12-27T17:10:00.000Z"
          }
        }
      ],
      "costUsd": 6.2,
      "comments": null,
      "problems": []
    },
    {
      "key": "ABC-103",
      "title": "Show the currency on the orders page",
      "type": "Story",
      "inPlan": true,
      "repos": [
        "acme-web"
      ],
      "jiraStatus": {
        "value": "To Do",
        "asOf": "2026-12-26T09:55:00.000Z"
      },
      "column": "ready",
      "why": "ready",
      "text": null,
      "stage": null,
      "running": false,
      "merged": false,
      "flags": [],
      "waitsFor": [
        {
          "kind": "ticket",
          "key": "ABC-102",
          "type": "contract",
          "state": "contract_ready"
        }
      ],
      "items": [],
      "quietItems": 0,
      "children": [],
      "costUsd": 0,
      "comments": null,
      "problems": []
    },
    {
      "key": "ABC-105",
      "title": "Add the currency column",
      "type": "Task",
      "inPlan": true,
      "repos": [
        "acme-api"
      ],
      "jiraStatus": {
        "value": "To Do",
        "asOf": "2026-12-27T08:00:00.000Z"
      },
      "column": "needs_you",
      "why": "item",
      "text": null,
      "stage": "plan",
      "running": false,
      "merged": false,
      "flags": [],
      "waitsFor": [],
      "items": [
        {
          "id": "ABC-105-3",
          "kind": "approve_plan",
          "title": "Plan is ready for ABC-105",
          "child": null,
          "createdAt": "2026-12-27T08:30:00.000Z"
        }
      ],
      "quietItems": 0,
      "children": [],
      "costUsd": 1.3,
      "comments": {
        "asOf": "2026-12-27T08:20:00.000Z",
        "total": 5,
        "latest": [
          {
            "author": "Olena Example",
            "automatic": false,
            "at": "2026-12-27T07:50:00.000Z",
            "text": "Old rows get EUR.",
            "cut": false
          }
        ]
      },
      "problems": []
    },
    {
      "key": "ABC-106",
      "title": "Fill the currency column",
      "type": "Bug",
      "inPlan": true,
      "repos": [
        "acme-api"
      ],
      "jiraStatus": null,
      "column": "needs_you",
      "why": "error",
      "text": "state.json cannot be read",
      "stage": null,
      "running": false,
      "merged": false,
      "flags": [],
      "waitsFor": [
        {
          "kind": "ticket",
          "key": "ABC-105",
          "type": "merged",
          "state": "open"
        }
      ],
      "items": [],
      "quietItems": 0,
      "children": [],
      "costUsd": 0.7,
      "comments": null,
      "problems": [
        "state.json"
      ]
    },
    {
      "key": "ABC-109",
      "title": "Export orders",
      "type": "Story",
      "inPlan": true,
      "repos": [
        "acme-api",
        "acme-web"
      ],
      "jiraStatus": {
        "value": "To Do",
        "asOf": "2026-12-26T09:55:00.000Z"
      },
      "column": "needs_you",
      "why": "split",
      "text": null,
      "stage": null,
      "running": false,
      "merged": false,
      "flags": [
        "split"
      ],
      "waitsFor": [],
      "items": [],
      "quietItems": 0,
      "children": [],
      "costUsd": 0,
      "comments": null,
      "problems": []
    }
  ]
};
