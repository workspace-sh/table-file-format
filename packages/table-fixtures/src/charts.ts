// Generated from fixtures/charts.table by scripts/generate.ts. Don't edit: change
// the fixture and run `npm run generate -w @workspace.sh/table-fixtures`.
import type { ParsedBundle } from "@workspace.sh/table-core";

export const chartsBundle: ParsedBundle = {
  "meta": {
    "format": "table",
    "formatVersion": 3,
    "title": "Charts",
    "tables": [
      "sales"
    ],
    "description": "Deals by stage, region and month, as each kind of chart.",
    "created_at": "2026-11-29T00:00:00Z",
    "modified_at": "2026-11-29T00:00:00Z",
    "generator": "table-file-format fixture"
  },
  "tables": {
    "sales": {
      "schema": {
        "fields": [
          {
            "name": "deal",
            "title": "Deal",
            "type": "string",
            "id": "wj3drgzdpnf54"
          },
          {
            "name": "stage",
            "title": "Stage",
            "type": "string",
            "id": "rxf5d8qd3dqne",
            "categories": [
              {
                "value": "lead",
                "label": "Lead",
                "color": "blue"
              },
              {
                "value": "talks",
                "label": "In talks",
                "color": "yellow"
              },
              {
                "value": "won",
                "label": "Won",
                "color": "green"
              },
              {
                "value": "lost",
                "label": "Lost",
                "color": "red"
              }
            ]
          },
          {
            "name": "region",
            "title": "Region",
            "type": "string",
            "id": "14j8umgczgrdp"
          },
          {
            "name": "value",
            "title": "Value",
            "type": "number",
            "display": "currency:EUR",
            "id": "95w77zuxmxfu9"
          },
          {
            "name": "closed",
            "title": "Closed",
            "type": "date",
            "id": "ih1r84kij94nr"
          }
        ]
      },
      "rows": [
        {
          "id": "wis97rft6rduh",
          "deal": "Deal 1",
          "stage": "lead",
          "region": "West",
          "value": 127500,
          "closed": "2026-10-12"
        },
        {
          "id": "7sk89dp1ex339",
          "deal": "Deal 2",
          "stage": "lead",
          "region": "West",
          "value": 57250,
          "closed": "2026-01-18"
        },
        {
          "id": "e5t4saqjfmjqq",
          "deal": "Deal 3",
          "stage": "lead",
          "region": "South",
          "value": 55500,
          "closed": "2026-05-10"
        },
        {
          "id": "j4zwed73333g6",
          "deal": "Deal 4",
          "stage": "won",
          "region": "North",
          "value": 30250,
          "closed": "2026-01-03"
        },
        {
          "id": "hk8idgyjgzbrp",
          "deal": "Deal 5",
          "stage": "won",
          "region": "South",
          "value": 99000,
          "closed": "2026-04-09"
        },
        {
          "id": "z6889766ufjgi",
          "deal": "Deal 6",
          "stage": "won",
          "region": "West",
          "value": 114500,
          "closed": "2026-06-06"
        },
        {
          "id": "bpzjbufozksqi",
          "deal": "Deal 7",
          "stage": "won",
          "region": "South",
          "value": 72500,
          "closed": "2026-10-27"
        },
        {
          "id": "qc9sbbt6ocshs",
          "deal": "Deal 8",
          "stage": "lost",
          "region": "East",
          "value": 40250,
          "closed": "2026-07-08"
        },
        {
          "id": "q6cip6y6sf8ac",
          "deal": "Deal 9",
          "stage": "talks",
          "region": "South",
          "value": 65500,
          "closed": "2026-02-26"
        },
        {
          "id": "f373fkkebj7j6",
          "deal": "Deal 10",
          "stage": "won",
          "region": "East",
          "value": 45750,
          "closed": "2026-06-18"
        },
        {
          "id": "ebyge5cpbop1x",
          "deal": "Deal 11",
          "stage": "won",
          "region": "East",
          "value": 75000,
          "closed": "2026-10-18"
        },
        {
          "id": "eds74ejbhmyjm",
          "deal": "Deal 12",
          "stage": "lead",
          "region": "North",
          "value": 101000,
          "closed": "2026-07-02"
        },
        {
          "id": "6gdxctnghbrhw",
          "deal": "Deal 13",
          "stage": "won",
          "region": "South",
          "value": 114500,
          "closed": "2026-06-09"
        },
        {
          "id": "6xoche483hwrx",
          "deal": "Deal 14",
          "stage": "talks",
          "region": "South",
          "value": 119500,
          "closed": "2026-08-10"
        },
        {
          "id": "jzjoe7qg39kqk",
          "deal": "Deal 15",
          "stage": "won",
          "region": "West",
          "value": 53250,
          "closed": "2026-02-14"
        },
        {
          "id": "swfzbi7hbai1r",
          "deal": "Deal 16",
          "stage": "lead",
          "region": "South",
          "value": 31250,
          "closed": "2026-04-03"
        },
        {
          "id": "tnmte5o3j9wft",
          "deal": "Deal 17",
          "stage": "lead",
          "region": "South",
          "value": 76250,
          "closed": "2026-05-03"
        },
        {
          "id": "bfofqro87yi4t",
          "deal": "Deal 18",
          "stage": "won",
          "region": "North",
          "value": 89250,
          "closed": "2026-05-23"
        },
        {
          "id": "8kodmcuup1hmt",
          "deal": "Deal 19",
          "stage": "talks",
          "region": "North",
          "value": 50000,
          "closed": "2026-04-02"
        },
        {
          "id": "bc6xhg593upqi",
          "deal": "Deal 20",
          "stage": "lead",
          "region": "South",
          "value": 57750,
          "closed": "2026-01-12"
        },
        {
          "id": "eyro5kdfa1x1n",
          "deal": "Deal 21",
          "stage": "talks",
          "region": "South",
          "value": 40250,
          "closed": "2026-01-15"
        },
        {
          "id": "oziwxnupsmyia",
          "deal": "Deal 22",
          "stage": "lead",
          "region": "East",
          "value": 70250,
          "closed": "2026-01-21"
        },
        {
          "id": "xyfofj3n3buuq",
          "deal": "Deal 23",
          "stage": "lead",
          "region": "South",
          "value": 102000,
          "closed": "2026-04-23"
        },
        {
          "id": "aw9j1jn5ebqfb",
          "deal": "Deal 24",
          "stage": "lead",
          "region": "East",
          "value": 59250,
          "closed": "2026-11-13"
        },
        {
          "id": "dbx9oy7rfr6or",
          "deal": "Deal 25",
          "stage": "won",
          "region": "South",
          "value": 127250,
          "closed": "2026-08-25"
        },
        {
          "id": "q79ar61ncrjio",
          "deal": "Deal 26",
          "stage": "won",
          "region": "East",
          "value": 97500,
          "closed": "2026-04-19"
        },
        {
          "id": "y6d9tgp911777",
          "deal": "Deal 27",
          "stage": "won",
          "region": "South",
          "value": 53750,
          "closed": "2026-03-03"
        },
        {
          "id": "b17rhtapprfjo",
          "deal": "Deal 28",
          "stage": "lost",
          "region": "South",
          "value": 111000,
          "closed": "2026-08-27"
        },
        {
          "id": "t8zq993bky9h3",
          "deal": "Deal 29",
          "stage": "talks",
          "region": "South",
          "value": 95250,
          "closed": "2026-10-12"
        },
        {
          "id": "w8iywi38cy1oz",
          "deal": "Deal 30",
          "stage": "lead",
          "region": "West",
          "value": 105250,
          "closed": "2026-07-03"
        },
        {
          "id": "5tdtgd1jxt5wc",
          "deal": "Deal 31",
          "stage": "won",
          "region": "West",
          "value": 29500,
          "closed": "2026-06-26"
        },
        {
          "id": "pfd4he19dek64",
          "deal": "Deal 32",
          "stage": "talks",
          "region": "East",
          "value": 62500,
          "closed": "2026-07-24"
        },
        {
          "id": "3xu638kkrp9qh",
          "deal": "Deal 33",
          "stage": "lost",
          "region": "West",
          "value": 76500,
          "closed": "2026-05-05"
        },
        {
          "id": "cxfmifwxzocb4",
          "deal": "Deal 34",
          "stage": "talks",
          "region": "South",
          "value": 90000,
          "closed": "2026-10-09"
        },
        {
          "id": "d9tzepftxa3h5",
          "deal": "Deal 35",
          "stage": "lost",
          "region": "North",
          "value": 42250,
          "closed": "2026-06-02"
        },
        {
          "id": "69yr37hxgqjjg",
          "deal": "Deal 36",
          "stage": "lost",
          "region": "West",
          "value": 40750,
          "closed": "2026-07-18"
        },
        {
          "id": "yeqnueo58gruc",
          "deal": "Deal 37",
          "stage": "talks",
          "region": "South",
          "value": 82750,
          "closed": "2026-01-01"
        },
        {
          "id": "u7twx6xxb4udb",
          "deal": "Deal 38",
          "stage": "lead",
          "region": "West",
          "value": 16250,
          "closed": "2026-01-09"
        },
        {
          "id": "5zq9ni4z3cy1r",
          "deal": "Deal 39",
          "stage": "lead",
          "region": "South",
          "value": 57750,
          "closed": "2026-04-25"
        },
        {
          "id": "q7qo1g9mq94dj",
          "deal": "Deal 40",
          "stage": "lost",
          "region": "North",
          "value": 45250,
          "closed": "2026-04-01"
        },
        {
          "id": "j4ddm3hw8fkic",
          "deal": "Deal 41",
          "stage": "lead",
          "region": "West",
          "value": 50000,
          "closed": "2026-11-10"
        },
        {
          "id": "zihkgyftfs48p",
          "deal": "Deal 42",
          "stage": "talks",
          "region": "East",
          "value": 85250,
          "closed": "2026-07-03"
        },
        {
          "id": "6czhcwz6b4x3n",
          "deal": "Deal 43",
          "stage": "talks",
          "region": "West",
          "value": 14000,
          "closed": "2026-01-26"
        },
        {
          "id": "ocriztinowtuy",
          "deal": "Deal 44",
          "stage": "won",
          "region": "North",
          "value": 9000,
          "closed": "2026-01-27"
        },
        {
          "id": "g67ao59e9myuj",
          "deal": "Deal 45",
          "stage": "won",
          "region": "East",
          "value": 58750,
          "closed": "2026-04-15"
        },
        {
          "id": "fc3kx4rn6wk5g",
          "deal": "Deal 46",
          "stage": "lost",
          "region": "East",
          "value": 105750,
          "closed": "2026-06-03"
        },
        {
          "id": "g49hmqe47x811",
          "deal": "Deal 47",
          "stage": "lead",
          "region": "East",
          "value": 65500,
          "closed": "2026-04-09"
        },
        {
          "id": "chxmxxj1cwr3o",
          "deal": "Deal 48",
          "stage": "lost",
          "region": "South",
          "value": 105000,
          "closed": "2026-05-26"
        },
        {
          "id": "7ngy6qhzn1q8d",
          "deal": "Deal 49",
          "stage": "lead",
          "region": "South",
          "value": 19500,
          "closed": "2026-02-12"
        },
        {
          "id": "mhoygspnzijnp",
          "deal": "Deal 50",
          "stage": "lost",
          "region": "North",
          "value": 118500,
          "closed": "2026-10-24"
        },
        {
          "id": "yw4zmurpn96r4",
          "deal": "Deal 51",
          "stage": "lead",
          "region": "West",
          "value": 102750,
          "closed": "2026-04-18"
        },
        {
          "id": "fk3t41u4dus44",
          "deal": "Deal 52",
          "stage": "lead",
          "region": "East",
          "value": 96250,
          "closed": "2026-03-07"
        },
        {
          "id": "3py5k58f3z7ke",
          "deal": "Deal 53",
          "stage": "lead",
          "region": "South",
          "value": 112000,
          "closed": "2026-07-26"
        },
        {
          "id": "fzkjs1kkrga9c",
          "deal": "Deal 54",
          "stage": "talks",
          "region": "North",
          "value": 91750,
          "closed": "2026-07-11"
        },
        {
          "id": "afkq3c6mpn3ka",
          "deal": "Deal 55",
          "stage": "talks",
          "region": "South",
          "value": 37500,
          "closed": "2026-01-24"
        },
        {
          "id": "nnw8a7u4ux5az",
          "deal": "Deal 56",
          "stage": "talks",
          "region": "West",
          "value": 40750,
          "closed": "2026-04-01"
        },
        {
          "id": "97xh7m63gres5",
          "deal": "Deal 57",
          "stage": "talks",
          "region": "West",
          "value": 70500,
          "closed": "2026-01-17"
        },
        {
          "id": "nefwfdaebr8ce",
          "deal": "Deal 58",
          "stage": "lost",
          "region": "West",
          "value": 42750,
          "closed": "2026-01-26"
        },
        {
          "id": "qrsokwt7jo6po",
          "deal": "Deal 59",
          "stage": "won",
          "region": "South",
          "value": 54750,
          "closed": "2026-03-12"
        },
        {
          "id": "cm3ktwako8dzh",
          "deal": "Deal 60",
          "stage": "won",
          "region": "North",
          "value": 38250,
          "closed": "2026-01-18"
        },
        {
          "id": "zoazjzifhqmd1",
          "deal": "Deal 61",
          "stage": "won",
          "region": "East",
          "value": 69500,
          "closed": "2026-07-21"
        },
        {
          "id": "wynqj154zde9q",
          "deal": "Deal 62",
          "stage": "won",
          "region": "North",
          "value": 48750,
          "closed": "2026-11-02"
        },
        {
          "id": "sugsq4uepz6ke",
          "deal": "Deal 63",
          "stage": "lead",
          "region": "South",
          "value": 96500,
          "closed": "2026-01-05"
        },
        {
          "id": "grjt3oydsh9xk",
          "deal": "Deal 64",
          "stage": "lost",
          "region": "North",
          "value": 41750,
          "closed": "2026-08-18"
        },
        {
          "id": "3mxkdgycj4c4m",
          "deal": "Deal 65",
          "stage": "won",
          "region": "North",
          "value": 44250,
          "closed": "2026-01-21"
        },
        {
          "id": "6ya57fhmqgoqn",
          "deal": "Deal 66",
          "stage": "lead",
          "region": "East",
          "value": 97000,
          "closed": "2026-01-02"
        },
        {
          "id": "5o1pfykoxckwc",
          "deal": "Deal 67",
          "stage": "lost",
          "region": "East",
          "value": 98750,
          "closed": "2026-05-08"
        },
        {
          "id": "66yb5qup3rkjn",
          "deal": "Deal 68",
          "stage": "lead",
          "region": "North",
          "value": 109500,
          "closed": "2026-07-06"
        },
        {
          "id": "jbbnenrnrzcra",
          "deal": "Deal 69",
          "stage": "lead",
          "region": "South",
          "value": 52000,
          "closed": "2026-06-04"
        },
        {
          "id": "nf16gegp1wi5o",
          "deal": "Deal 70",
          "stage": "lead",
          "region": "East",
          "value": 42000,
          "closed": "2026-01-02"
        },
        {
          "id": "w61b4b5gs6dpf",
          "deal": "Deal 71",
          "stage": "won",
          "region": "East",
          "value": 47750,
          "closed": "2026-06-14"
        },
        {
          "id": "c1dys9g9m9sok",
          "deal": "Deal 72",
          "stage": "lead",
          "region": "South",
          "value": 95500,
          "closed": "2026-01-08"
        },
        {
          "id": "k8f9gwsg33f5b",
          "deal": "Deal 73",
          "stage": "talks",
          "region": "East",
          "value": 67500,
          "closed": "2026-08-14"
        },
        {
          "id": "kaq7enswjhwk7",
          "deal": "Deal 74",
          "stage": "talks",
          "region": "East",
          "value": 116000,
          "closed": "2026-10-08"
        },
        {
          "id": "i7xctujjxwskx",
          "deal": "Deal 75",
          "stage": "talks",
          "region": "South",
          "value": 47000,
          "closed": "2026-03-24"
        },
        {
          "id": "kgcajjuu5tcgg",
          "deal": "Deal 76",
          "stage": "lead",
          "region": "West",
          "value": 69250,
          "closed": "2026-02-02"
        },
        {
          "id": "35q17bjo3yx54",
          "deal": "Deal 77",
          "stage": "won",
          "region": "South",
          "value": 92750,
          "closed": "2026-01-06"
        },
        {
          "id": "75wog4x3ko567",
          "deal": "Deal 78",
          "stage": "lead",
          "region": "West",
          "value": 76250,
          "closed": "2026-02-22"
        },
        {
          "id": "wya9gnopkcsg7",
          "deal": "Deal 79",
          "stage": "won",
          "region": "West",
          "value": 79500,
          "closed": "2026-03-01"
        },
        {
          "id": "i47pm38sdota3",
          "deal": "Deal 80",
          "stage": "lead",
          "region": "North",
          "value": 79500,
          "closed": "2026-06-14"
        },
        {
          "id": "ogqu3q37pkerc",
          "deal": "Deal 81",
          "stage": "talks",
          "region": "South",
          "value": 44500,
          "closed": "2026-06-12"
        },
        {
          "id": "71e6sqtao5m6y",
          "deal": "Deal 82",
          "stage": "won",
          "region": "East",
          "value": 75750,
          "closed": "2026-07-08"
        },
        {
          "id": "w695fzjuadfwe",
          "deal": "Deal 83",
          "stage": "won",
          "region": "East",
          "value": 103000,
          "closed": "2026-05-19"
        },
        {
          "id": "ypr1ogjqmhsjp",
          "deal": "Deal 84",
          "stage": "lost",
          "region": "South",
          "value": 84000,
          "closed": "2026-01-23"
        },
        {
          "id": "fuc9pfh88o4qe",
          "deal": "Deal 85",
          "stage": "talks",
          "region": "North",
          "value": 107750,
          "closed": "2026-11-15"
        },
        {
          "id": "9x9kykw7917z5",
          "deal": "Deal 86",
          "stage": "talks",
          "region": "North",
          "value": 37000,
          "closed": "2026-03-21"
        },
        {
          "id": "bbnig69jnp4ei",
          "deal": "Deal 87",
          "stage": "lead",
          "region": "East",
          "value": 69500,
          "closed": "2026-06-16"
        },
        {
          "id": "p15i5od11s93i",
          "deal": "Deal 88",
          "stage": "won",
          "region": "East",
          "value": 106750,
          "closed": "2026-10-12"
        },
        {
          "id": "98icwuefn33d3",
          "deal": "Deal 89",
          "stage": "talks",
          "region": "North",
          "value": 23750,
          "closed": "2026-04-07"
        },
        {
          "id": "dajfpn7mgmn4g",
          "deal": "Deal 90",
          "stage": "lost",
          "region": "North",
          "value": 81000,
          "closed": "2026-08-28"
        },
        {
          "id": "uoum4nwb5d9n8",
          "deal": "Deal 91",
          "stage": "won",
          "region": "West",
          "value": 87500,
          "closed": "2026-03-23"
        },
        {
          "id": "hryaj64gf6pjy",
          "deal": "Deal 92",
          "stage": "talks",
          "region": "North",
          "value": 117500,
          "closed": "2026-07-22"
        },
        {
          "id": "fp8e6btxhmdzj",
          "deal": "Deal 93",
          "stage": "won",
          "region": "North",
          "value": 47500,
          "closed": "2026-02-21"
        },
        {
          "id": "97odnydyfauuk",
          "deal": "Deal 94",
          "stage": "lost",
          "region": "West",
          "value": 119750,
          "closed": "2026-10-02"
        },
        {
          "id": "zh6kj8zk46aht",
          "deal": "Deal 95",
          "stage": "won",
          "region": "East",
          "value": 63250,
          "closed": "2026-06-09"
        },
        {
          "id": "iyju5xaaaqh1y",
          "deal": "Deal 96",
          "stage": "talks",
          "region": "East",
          "value": 60000,
          "closed": "2026-01-06"
        },
        {
          "id": "n1jjt9sf9acqu",
          "deal": "Deal 97",
          "stage": "won",
          "region": "West",
          "value": 105500,
          "closed": "2026-11-23"
        },
        {
          "id": "oya7fsrq3ow6c",
          "deal": "Deal 98",
          "stage": "lead",
          "region": "South",
          "value": 29750,
          "closed": "2026-04-06"
        },
        {
          "id": "zs3jxn9zgz7fj",
          "deal": "Deal 99",
          "stage": "talks",
          "region": "North",
          "value": 66000,
          "closed": "2026-05-09"
        },
        {
          "id": "bgnp9pot5gheo",
          "deal": "Deal 100",
          "stage": "won",
          "region": "East",
          "value": 67500,
          "closed": "2026-10-06"
        },
        {
          "id": "fbdnz79r38fow",
          "deal": "Deal 101",
          "stage": "won",
          "region": "North",
          "value": 115500,
          "closed": "2026-07-17"
        },
        {
          "id": "mhkzxqmnosdbd",
          "deal": "Deal 102",
          "stage": "lead",
          "region": "West",
          "value": 37000,
          "closed": "2026-07-04"
        },
        {
          "id": "wycuhg6wzoa8z",
          "deal": "Deal 103",
          "stage": "talks",
          "region": "South",
          "value": 70250,
          "closed": "2026-03-08"
        },
        {
          "id": "y7cnkqrzehgab",
          "deal": "Deal 104",
          "stage": "won",
          "region": "West",
          "value": 57250,
          "closed": "2026-03-11"
        },
        {
          "id": "68zjiqdmhjhjt",
          "deal": "Deal 105",
          "stage": "talks",
          "region": "South",
          "value": 37750,
          "closed": "2026-04-01"
        },
        {
          "id": "1iko9gw768jdp",
          "deal": "Deal 106",
          "stage": "won",
          "region": "East",
          "value": 37250,
          "closed": "2026-05-09"
        },
        {
          "id": "z5oxxga14kd1j",
          "deal": "Deal 107",
          "stage": "lost",
          "region": "North",
          "value": 74500,
          "closed": "2026-04-26"
        },
        {
          "id": "iehy1mz5n4ptm",
          "deal": "Deal 108",
          "stage": "lead",
          "region": "South",
          "value": 108750,
          "closed": "2026-10-25"
        },
        {
          "id": "mcff9tmpecucy",
          "deal": "Deal 109",
          "stage": "lead",
          "region": "West",
          "value": 110250,
          "closed": "2026-04-02"
        },
        {
          "id": "si19fy46etxmz",
          "deal": "Deal 110",
          "stage": "lead",
          "region": "East",
          "value": 115500,
          "closed": "2026-10-20"
        },
        {
          "id": "shr8sxwad1g9h",
          "deal": "Deal 111",
          "stage": "won",
          "region": "South",
          "value": 8500,
          "closed": "2026-01-08"
        },
        {
          "id": "qmkguobbgcob7",
          "deal": "Deal 112",
          "stage": "won",
          "region": "West",
          "value": 23000,
          "closed": "2026-02-12"
        },
        {
          "id": "mnt879t8883eq",
          "deal": "Deal 113",
          "stage": "lost",
          "region": "South",
          "value": 95500,
          "closed": "2026-02-19"
        },
        {
          "id": "3kba4n3dzi3xi",
          "deal": "Deal 114",
          "stage": "won",
          "region": "East",
          "value": 85250,
          "closed": "2026-08-28"
        },
        {
          "id": "dwjsx5yzgmrw5",
          "deal": "Deal 115",
          "stage": "lead",
          "region": "North",
          "value": 70750,
          "closed": "2026-10-05"
        },
        {
          "id": "37nnnttngo8y5",
          "deal": "Deal 116",
          "stage": "lead",
          "region": "North",
          "value": 66750,
          "closed": "2026-07-04"
        },
        {
          "id": "sk8dtf7jh8e14",
          "deal": "Deal 117",
          "stage": "won",
          "region": "East",
          "value": 53000,
          "closed": "2026-05-24"
        },
        {
          "id": "17qacz7u66ubx",
          "deal": "Deal 118",
          "stage": "talks",
          "region": "South",
          "value": 75500,
          "closed": "2026-02-18"
        },
        {
          "id": "3yskxww9t1p1d",
          "deal": "Deal 119",
          "stage": "won",
          "region": "South",
          "value": 100500,
          "closed": "2026-07-03"
        },
        {
          "id": "shdahsgqj4ise",
          "deal": "Deal 120",
          "stage": "won",
          "region": "East",
          "value": 112250,
          "closed": "2026-11-04"
        },
        {
          "id": "te4gy4893j4t8",
          "deal": "Deal 121",
          "stage": "talks",
          "region": "West",
          "value": 122500,
          "closed": "2026-08-15"
        },
        {
          "id": "s1s3awy9ahumu",
          "deal": "Deal 122",
          "stage": "won",
          "region": "West",
          "value": 95500,
          "closed": "2026-05-13"
        },
        {
          "id": "qfiwxwp5ybdo9",
          "deal": "Deal 123",
          "stage": "talks",
          "region": "East",
          "value": 114750,
          "closed": "2026-11-20"
        },
        {
          "id": "5a7snshyrqg4z",
          "deal": "Deal 124",
          "stage": "won",
          "region": "South",
          "value": 54000,
          "closed": "2026-07-14"
        },
        {
          "id": "3hifkzwzrum81",
          "deal": "Deal 125",
          "stage": "won",
          "region": "West",
          "value": 114750,
          "closed": "2026-08-06"
        },
        {
          "id": "1pc4mdgsn4yyu",
          "deal": "Deal 126",
          "stage": "won",
          "region": "North",
          "value": 80750,
          "closed": "2026-10-13"
        },
        {
          "id": "ybcm9tjc48jkg",
          "deal": "Deal 127",
          "stage": "lead",
          "region": "North",
          "value": 31750,
          "closed": "2026-02-17"
        },
        {
          "id": "75dywjxstkntg",
          "deal": "Deal 128",
          "stage": "lost",
          "region": "North",
          "value": 78500,
          "closed": "2026-08-07"
        },
        {
          "id": "abdq3nhdxxqnk",
          "deal": "Deal 129",
          "stage": "lost",
          "region": "South",
          "value": 74250,
          "closed": "2026-08-01"
        },
        {
          "id": "u4o9rxaq4u39b",
          "deal": "Deal 130",
          "stage": "won",
          "region": "South",
          "value": 45000,
          "closed": "2026-08-06"
        },
        {
          "id": "samy13z8iai3r",
          "deal": "Deal 131",
          "stage": "lost",
          "region": "West",
          "value": 58750,
          "closed": "2026-03-18"
        },
        {
          "id": "ac71sx5ntbijx",
          "deal": "Deal 132",
          "stage": "won",
          "region": "North",
          "value": 43000,
          "closed": "2026-04-09"
        },
        {
          "id": "eh7xkzsp3apu6",
          "deal": "Deal 133",
          "stage": "won",
          "region": "South",
          "value": 99750,
          "closed": "2026-10-22"
        },
        {
          "id": "ohzx3pe8ftabj",
          "deal": "Deal 134",
          "stage": "talks",
          "region": "West",
          "value": 104750,
          "closed": "2026-03-03"
        },
        {
          "id": "qwcgrzucrufq1",
          "deal": "Deal 135",
          "stage": "lead",
          "region": "West",
          "value": 50000,
          "closed": "2026-03-12"
        },
        {
          "id": "7etmbzs4b7x3s",
          "deal": "Deal 136",
          "stage": "lost",
          "region": "North",
          "value": 53250,
          "closed": "2026-07-10"
        },
        {
          "id": "tqn3nk5cujanu",
          "deal": "Deal 137",
          "stage": "won",
          "region": "South",
          "value": 82250,
          "closed": "2026-02-27"
        },
        {
          "id": "9o5sy81ndx8nw",
          "deal": "Deal 138",
          "stage": "lead",
          "region": "East",
          "value": 113750,
          "closed": "2026-04-03"
        },
        {
          "id": "3qtfs5hihdp5e",
          "deal": "Deal 139",
          "stage": "talks",
          "region": "South",
          "value": 35500,
          "closed": "2026-07-23"
        },
        {
          "id": "omkxoxdkss4fc",
          "deal": "Deal 140",
          "stage": "won",
          "region": "South",
          "value": 59250,
          "closed": "2026-10-22"
        }
      ],
      "views": [
        {
          "id": "96xxyhesuejxi",
          "name": "Value by stage",
          "layout": "chart",
          "mark": "bar",
          "encoding": {
            "x": {
              "field": "stage",
              "type": "nominal"
            },
            "y": {
              "field": "value",
              "aggregate": "sum",
              "type": "quantitative"
            }
          }
        },
        {
          "id": "85kj73p81yz9p",
          "name": "By month and region",
          "layout": "chart",
          "mark": "bar",
          "encoding": {
            "x": {
              "field": "closed",
              "type": "ordinal",
              "timeUnit": "utcyearmonth"
            },
            "y": {
              "field": "value",
              "aggregate": "sum",
              "type": "quantitative"
            },
            "color": {
              "field": "region",
              "type": "nominal"
            }
          }
        },
        {
          "id": "ndtuc8uh8kwh7",
          "name": "Average deal",
          "layout": "chart",
          "mark": "line",
          "encoding": {
            "x": {
              "field": "closed",
              "type": "ordinal",
              "timeUnit": "utcyearmonth"
            },
            "y": {
              "field": "value",
              "aggregate": "mean",
              "type": "quantitative"
            },
            "color": {
              "field": "region",
              "type": "nominal"
            }
          }
        },
        {
          "id": "z1krny79fiog9",
          "name": "Value over time",
          "layout": "chart",
          "mark": "area",
          "encoding": {
            "x": {
              "field": "closed",
              "type": "ordinal",
              "timeUnit": "utcyearmonth"
            },
            "y": {
              "field": "value",
              "aggregate": "sum",
              "type": "quantitative"
            },
            "color": {
              "field": "region",
              "type": "nominal"
            }
          }
        },
        {
          "id": "59cwysf1oxfeb",
          "name": "Share by stage",
          "layout": "chart",
          "mark": "arc",
          "encoding": {
            "color": {
              "field": "stage",
              "type": "nominal"
            },
            "theta": {
              "field": "value",
              "aggregate": "sum",
              "type": "quantitative"
            }
          }
        },
        {
          "id": "b3j1zmkguwams",
          "name": "All deals",
          "layout": "table"
        }
      ],
      "meta": {
        "title": "Sales"
      },
      "path": "fixtures/charts.table/tables/sales",
      "rowFiles": [
        {
          "name": "0001.ndjson",
          "ids": [
            "wis97rft6rduh",
            "7sk89dp1ex339",
            "e5t4saqjfmjqq",
            "j4zwed73333g6",
            "hk8idgyjgzbrp",
            "z6889766ufjgi",
            "bpzjbufozksqi",
            "qc9sbbt6ocshs",
            "q6cip6y6sf8ac",
            "f373fkkebj7j6",
            "ebyge5cpbop1x",
            "eds74ejbhmyjm",
            "6gdxctnghbrhw",
            "6xoche483hwrx",
            "jzjoe7qg39kqk",
            "swfzbi7hbai1r",
            "tnmte5o3j9wft",
            "bfofqro87yi4t",
            "8kodmcuup1hmt",
            "bc6xhg593upqi",
            "eyro5kdfa1x1n",
            "oziwxnupsmyia",
            "xyfofj3n3buuq",
            "aw9j1jn5ebqfb",
            "dbx9oy7rfr6or",
            "q79ar61ncrjio",
            "y6d9tgp911777",
            "b17rhtapprfjo",
            "t8zq993bky9h3",
            "w8iywi38cy1oz",
            "5tdtgd1jxt5wc",
            "pfd4he19dek64",
            "3xu638kkrp9qh",
            "cxfmifwxzocb4",
            "d9tzepftxa3h5",
            "69yr37hxgqjjg",
            "yeqnueo58gruc",
            "u7twx6xxb4udb",
            "5zq9ni4z3cy1r",
            "q7qo1g9mq94dj",
            "j4ddm3hw8fkic",
            "zihkgyftfs48p",
            "6czhcwz6b4x3n",
            "ocriztinowtuy",
            "g67ao59e9myuj",
            "fc3kx4rn6wk5g",
            "g49hmqe47x811",
            "chxmxxj1cwr3o",
            "7ngy6qhzn1q8d",
            "mhoygspnzijnp",
            "yw4zmurpn96r4",
            "fk3t41u4dus44",
            "3py5k58f3z7ke",
            "fzkjs1kkrga9c",
            "afkq3c6mpn3ka",
            "nnw8a7u4ux5az",
            "97xh7m63gres5",
            "nefwfdaebr8ce",
            "qrsokwt7jo6po",
            "cm3ktwako8dzh",
            "zoazjzifhqmd1",
            "wynqj154zde9q",
            "sugsq4uepz6ke",
            "grjt3oydsh9xk",
            "3mxkdgycj4c4m",
            "6ya57fhmqgoqn",
            "5o1pfykoxckwc",
            "66yb5qup3rkjn",
            "jbbnenrnrzcra",
            "nf16gegp1wi5o",
            "w61b4b5gs6dpf",
            "c1dys9g9m9sok",
            "k8f9gwsg33f5b",
            "kaq7enswjhwk7",
            "i7xctujjxwskx",
            "kgcajjuu5tcgg",
            "35q17bjo3yx54",
            "75wog4x3ko567",
            "wya9gnopkcsg7",
            "i47pm38sdota3",
            "ogqu3q37pkerc",
            "71e6sqtao5m6y",
            "w695fzjuadfwe",
            "ypr1ogjqmhsjp",
            "fuc9pfh88o4qe",
            "9x9kykw7917z5",
            "bbnig69jnp4ei",
            "p15i5od11s93i",
            "98icwuefn33d3",
            "dajfpn7mgmn4g",
            "uoum4nwb5d9n8",
            "hryaj64gf6pjy",
            "fp8e6btxhmdzj",
            "97odnydyfauuk",
            "zh6kj8zk46aht",
            "iyju5xaaaqh1y",
            "n1jjt9sf9acqu",
            "oya7fsrq3ow6c",
            "zs3jxn9zgz7fj",
            "bgnp9pot5gheo",
            "fbdnz79r38fow",
            "mhkzxqmnosdbd",
            "wycuhg6wzoa8z",
            "y7cnkqrzehgab",
            "68zjiqdmhjhjt",
            "1iko9gw768jdp",
            "z5oxxga14kd1j",
            "iehy1mz5n4ptm",
            "mcff9tmpecucy",
            "si19fy46etxmz",
            "shr8sxwad1g9h",
            "qmkguobbgcob7",
            "mnt879t8883eq",
            "3kba4n3dzi3xi",
            "dwjsx5yzgmrw5",
            "37nnnttngo8y5",
            "sk8dtf7jh8e14",
            "17qacz7u66ubx",
            "3yskxww9t1p1d",
            "shdahsgqj4ise",
            "te4gy4893j4t8",
            "s1s3awy9ahumu",
            "qfiwxwp5ybdo9",
            "5a7snshyrqg4z",
            "3hifkzwzrum81",
            "1pc4mdgsn4yyu",
            "ybcm9tjc48jkg",
            "75dywjxstkntg",
            "abdq3nhdxxqnk",
            "u4o9rxaq4u39b",
            "samy13z8iai3r",
            "ac71sx5ntbijx",
            "eh7xkzsp3apu6",
            "ohzx3pe8ftabj",
            "qwcgrzucrufq1",
            "7etmbzs4b7x3s",
            "tqn3nk5cujanu",
            "9o5sy81ndx8nw",
            "3qtfs5hihdp5e",
            "omkxoxdkss4fc"
          ]
        }
      ]
    }
  },
  "path": "fixtures/charts.table"
};
