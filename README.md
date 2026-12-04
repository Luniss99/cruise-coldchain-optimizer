# Cruise Cold-Chain & Ripening Energy Optimizer

An engineering simulation and scheduling tool that reduces auxiliary refrigeration electrical demand (`kWh`) and chilling-injury food spoilage on long-haul passenger cruises by aligning cold-room temperature zones and mid-voyage port loading schedules with produce ripening kinetics.

## Engineering & Thermodynamic Model
- **Three-Zone Shipboard Refrigeration:** Replaces uniform `2.0°C` cold-room operation with three temperature-controlled zones (`Zone A: 1.0°C`, `Zone B: 6.5°C`, `Zone C: 12.5°C`) parameterized from *USDA Agricultural Handbook No. 66*.
- **Carnot Marine Chiller COP:** Models evaporator/condenser temperature lift against seawater cooling temperature to quantify auxiliary electrical savings (`kWh`) and avoided auxiliary engine emissions (`0.54 kg CO2/kWh`, *IMO Fourth GHG Study*).
- **Staggered Port Loading:** Schedules chill-sensitive and late-voyage produce batches for mid-voyage port replenishment so items reach peak ripeness on their scheduled galley consumption day without multi-week compressor load.

## Repository Contents
- `index.html`, `styles.css`, `app.js` — Interactive 3-view maritime simulator ready for static deployment on GitHub Pages (zero backend cost, zero PII).
- `src/optimizer.py` — Standalone Python thermodynamic & ripening kinetics calculation module.
