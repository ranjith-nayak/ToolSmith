# SkyCast API guide

Welcome! Most people start by looking up a place. Call /search with a city name (`q`)
and you'll get matches back, each with a name, lat and lon.

Need conditions right now? Use /current with a `city` for live weather: temperature
in Celsius (`tempC`) and a short description.

For the days ahead, /forecast returns up to 7 days, with the chance of rain
(`rainChance`, a percentage) for each one.

Everything is GET and returns JSON.

Note: forecasts take coordinates, not city names.
