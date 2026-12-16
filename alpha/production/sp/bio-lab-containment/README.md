**Bio-Lab Containment (Outbreak vs. Hazmat Containment)**
* **Manifold:** $6 \times 6$ modular research facility with airlocks, ventilation shafts, and quarantine zones.
* **Dynamics:** One Team SP directs mutating swarm spores through vents and unsealed doors, while the Hazmat Leader coordinates robotic scrubbers and remote bulkhead locks to seal off sectors before breach threshold.



---

### Why These Fit HSG Out of the Box

Every single one reuses your exact existing infrastructure without changing the core protocol:

* **`Arena SP`:** Swap `engine.js` rules and tile types on a compact discrete grid.
* **`Team SPs`:** Drop in deterministic C++ (QNX) or JS potential-field / pathfinding solvers that accept `suggest_target` from their Team Leader.
* **`Broadcaster SP` & `Promoter SP`:** Render custom themed SVGs (radar scopes, thermal maps, network graphs, or orbital charts) and inject live event banners (`breach`, `salvage`, `containment`) to Seat portals.