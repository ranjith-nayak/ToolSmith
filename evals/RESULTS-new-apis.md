# Results

Model: gemini-3.1-flash-lite. Date: 2026-12-27. APIs: 5.

- Passed first time: **89%** (16 of 18 tools)
- Passed after self-repair: **94%** (17 of 18 tools)
- Of those, passed with a lighter check (a real, non-empty answer, but no field name to confirm): 2
- APIs where no tools could be built: 0

| API | Tools | First time | After repair |
|---|---|---|---|
| hacker-news | 4 | 4 | 4 |
| crossref | 4 | 3 | 4 |
| datamuse | 2 | 2 | 2 |
| us-weather | 4 | 4 | 4 |
| open-brewery | 4 | 3 | 3 |
