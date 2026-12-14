// Generated from fixtures/signups.table by scripts/generate.ts. Don't edit: change
// the fixture and run `npm run generate -w @workspace.sh/table-fixtures`.
import type { ParsedBundle } from "@workspace.sh/table-core";

export const signupsBundle: ParsedBundle = {
  "meta": {
    "format": "table",
    "formatVersion": 3,
    "title": "Sign-ups",
    "tables": [
      "signups"
    ],
    "description": "A form, and three views of what it collects: the owners', the members' and the form itself. Nothing in this example is encrypted.",
    "created_at": "2026-12-13T00:00:00Z",
    "modified_at": "2026-12-13T00:00:00Z",
    "generator": "table-file-format fixture"
  },
  "tables": {
    "signups": {
      "schema": {
        "fields": [
          {
            "id": "edo3uxkf5wfry",
            "name": "name",
            "type": "string",
            "title": "Name",
            "constraints": {
              "required": true,
              "maxLength": 80
            }
          },
          {
            "id": "aorkh5w1gdd37",
            "name": "email",
            "type": "string",
            "title": "Email",
            "format": "email",
            "constraints": {
              "required": true,
              "unique": true
            },
            "x-tier": 1
          },
          {
            "id": "7yfj9gjwqhktd",
            "name": "platforms",
            "type": "array",
            "title": "Platforms",
            "categories": [
              {
                "value": "mac",
                "label": "Mac",
                "color": "blue"
              },
              {
                "value": "iphone",
                "label": "iPhone",
                "color": "indigo"
              },
              {
                "value": "android",
                "label": "Android",
                "color": "green"
              },
              {
                "value": "linux",
                "label": "Linux",
                "color": "orange"
              },
              {
                "value": "web",
                "label": "Web",
                "color": "gray"
              }
            ]
          },
          {
            "id": "xjsra8cdgjcmp",
            "name": "team_size",
            "type": "integer",
            "title": "Team size",
            "constraints": {
              "minimum": 1,
              "maximum": 10000
            }
          },
          {
            "id": "ew7kgjqepfnz5",
            "name": "uses_today",
            "type": "string",
            "title": "Uses today",
            "constraints": {
              "maxLength": 500
            }
          },
          {
            "id": "dgrtm6qo7ct8a",
            "name": "newsletter",
            "type": "boolean",
            "title": "Newsletter"
          },
          {
            "id": "nbhbjybtrepd4",
            "name": "signed_up_at",
            "type": "datetime",
            "title": "Signed up"
          },
          {
            "id": "q97o6x6pu759d",
            "name": "status",
            "type": "string",
            "title": "Status",
            "categories": [
              {
                "value": "new",
                "label": "New",
                "color": "gray"
              },
              {
                "value": "invited",
                "label": "Invited",
                "color": "blue"
              },
              {
                "value": "joined",
                "label": "Joined",
                "color": "green"
              }
            ]
          },
          {
            "id": "5o9g8wdq79twr",
            "name": "notes",
            "type": "string",
            "title": "Notes",
            "description": "For the owners: never asked for.",
            "x-tier": 1
          }
        ],
        "schema-version": 1
      },
      "rows": [
        {
          "id": "yhdiq49pj16qtqm6tf344rtkxd",
          "name": "Ada Mensah",
          "email": "ada@northwind.example",
          "platforms": [
            "mac",
            "iphone"
          ],
          "team_size": 6,
          "uses_today": "A shared drive, and a lot of email.",
          "newsletter": true,
          "signed_up_at": "2026-12-01T09:12:00Z",
          "status": "joined",
          "notes": "Asked about tables."
        },
        {
          "id": "anpsthq9386cushubw5qf5h33k",
          "name": "Tomás Rey",
          "email": "tomas@faroltextil.example",
          "platforms": [
            "android",
            "web"
          ],
          "team_size": 2,
          "signed_up_at": "2026-12-04T16:40:00Z",
          "status": "invited"
        },
        {
          "id": "4xs9cjou6ujoo8m7e1jbsz8rbq",
          "name": "Ingrid Solheim",
          "email": "ingrid@fjordlab.example",
          "platforms": [
            "linux"
          ],
          "team_size": 14,
          "uses_today": "Git, for everything.",
          "newsletter": false,
          "signed_up_at": "2026-12-09T11:05:00Z",
          "status": "new"
        },
        {
          "id": "k4snxbomymqge35c63t8op8n6w",
          "name": "佐藤 美咲",
          "email": "misaki@kumolabs.example",
          "platforms": [
            "mac",
            "web"
          ],
          "signed_up_at": "2026-12-11T02:31:00Z",
          "status": "new"
        }
      ],
      "views": [
        {
          "id": "t9hm43aw4w4e9",
          "name": "All sign-ups",
          "layout": "table",
          "audience": "owners",
          "sort": [
            {
              "field": "signed_up_at",
              "direction": "desc"
            }
          ]
        },
        {
          "id": "adm31zauk98sg",
          "name": "Progress",
          "layout": "table",
          "audience": "members",
          "fields": [
            "name",
            "platforms",
            "team_size",
            "signed_up_at",
            "status"
          ],
          "sort": [
            {
              "field": "signed_up_at",
              "direction": "desc"
            }
          ]
        },
        {
          "id": "6ukc6eci5u1cn",
          "name": "Sign up",
          "layout": "form",
          "audience": "link",
          "fields": [
            "name",
            "email",
            "platforms",
            "team_size",
            "uses_today",
            "newsletter"
          ],
          "form": {
            "title": "Join the alpha",
            "description": "We'll write when there's a place for you. It usually takes **a week or two**.",
            "questions": {
              "name": {
                "label": "Your name",
                "autocomplete": "name"
              },
              "email": {
                "help": "We'll only use this to write to you about the alpha.",
                "autocomplete": "email"
              },
              "platforms": {
                "label": "Where would you use it?",
                "help": "Choose as many as you like.",
                "required": true
              },
              "team_size": {
                "label": "How many of you are there?"
              },
              "uses_today": {
                "label": "What do you use today to share files?"
              },
              "newsletter": {
                "label": "Send me news now and then"
              }
            },
            "max_per_person": 1,
            "closes": "2099-12-31T23:59:59Z",
            "consent": "I agree to be written to about the alpha.",
            "confirmation": "Thank you. You're on the list.",
            "time_field": "signed_up_at",
            "retain": "P10Y",
            "hold": [
              {
                "filter": [
                  {
                    "field": "uses_today",
                    "operator": "contains",
                    "value": "://"
                  }
                ]
              },
              {
                "filter": [
                  {
                    "field": "name",
                    "operator": "contains",
                    "value": "://"
                  }
                ]
              }
            ]
          }
        }
      ],
      "meta": {
        "title": "Sign-ups",
        "description": "People who asked for a place.",
        "created_at": "2026-12-13T00:00:00Z",
        "modified_at": "2026-12-13T00:00:00Z"
      },
      "path": "fixtures/signups.table/tables/signups",
      "rowFiles": [
        {
          "name": "0001.ndjson",
          "ids": [
            "yhdiq49pj16qtqm6tf344rtkxd",
            "anpsthq9386cushubw5qf5h33k",
            "4xs9cjou6ujoo8m7e1jbsz8rbq",
            "k4snxbomymqge35c63t8op8n6w"
          ]
        }
      ]
    }
  },
  "path": "fixtures/signups.table"
};
