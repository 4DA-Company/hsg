# HSG Distributed Service Point Topology — Architecture & Contributor Invitation

Welcome, builders, systems hackers, and distributed-computing enthusiasts!

**HSG** is a decentralized, multi-agent sports simulation built on **MAYA / TDPnet**, where every participant—whether a match engine, an AI solver running on QNX/QEMU, a live SVG broadcast station, a promotional ticker, or a human playmaker—is an autonomous **Service Point (`SP`)** communicating over the `[NAME].hsg.maya.4da` mesh.

There is no monolithic game server. Everything is decoupled into independent Service Points speaking `request`, `response`, and `notify` over lightweight JSON/WebSocket packet envelopes.

---

## 1. Communication Topology

The diagram below shows how state, tactical moves, playmaker intent, and live SVG feeds flow across the Service Points:

```text
                    +-------------------+
                    |      GAMER        |
                    |  (Player Portal)  |
                    +---------+---------+
                              |
                              | request / notify: suggest_target
                              v
+---------------+   +-------------------+   state_tick / goal / turnover   +---------------+
|     TEAM      |-->|       ARENA       |--------------------------------->|   PROMOTER    |
| (Solver SPs:  |<--|   (Engine + Host) |                                  | (Ads/Tickers) |
|  C++/QNX, JS) |   +---------+---------+                                  +---------------+
+---------------+             |
   request: solve /           | event: state_tick, goal, turnover
   response: moves            v
                    +-------------------+
                    |    BROADCASTER    |
                    | (SVG Compositor)  |
                    +----+---------+----+
                         |         |
         event: svg_frame|         |event: svg_frame
         (minimal view)  |         |(full broadcast + tails)
                         v         v
                +----------+     +-------------+
                |  GAMER   |     |  SPECTATOR  |
                | (Portal) |     |  (Portal)   |
                +----------+     +-------------+


##More details - It might change
graph TD
    %% Human & External Actors
    Playmaker["Human Playmaker<br/>(Tactical Input)"]
    FanA["Spectator / Sponsor A<br/>(Primary Buyer)"]
    FanB["Spectator / Sponsor B<br/>(Secondary Buyer)"]
    Broadcaster["Human / AI Commentator<br/>(Commentator Node)"]

    %% Core MAYA Service Points
    Promoter["Promoter SP<br/>(TournamentPromoter)"]
    Arena["Arena SP<br/>(Football / Basketball / Hockey)"]
    HomeTeam["Team Engine SP — Home<br/>(SATPMTeam)"]
    AwayTeam["Team Engine SP — Away<br/>(SATPMTeam)"]
    PressRoom["PressRoom SP<br/>(LivePressRoom)"]
    Seat1["Seat SP #1<br/>(SpectatorSeat)"]
    SeatN["Seat SP #N<br/>(SpectatorSeat)"]

    %% Playmaker Intent -> Team Engine
    Playmaker -->|"suggestTarget({col, row})"| HomeTeam

    %% Team Engine <-> Arena Loop
    Arena <-->|"1. snapshot / delta<br/>2. submitMove(nextFormation, passTarget, sequenceTail)"| HomeTeam
    Arena <-->|"1. snapshot / delta<br/>2. submitMove(nextFormation, passTarget, sequenceTail)"| AwayTeam

    %% Promoter Orchestration & Escrow
    Promoter -->|"registerTeam / scheduleMatch"| HomeTeam
    Promoter -->|"registerTeam / scheduleMatch"| AwayTeam
    Promoter -->|"issueSeatLease(signature)"| Seat1
    Promoter -->|"issueSeatLease(signature)"| SeatN
    Promoter <-->|"settleTournament(finalScore)"| Arena

    %% Arena Telemetry Multicast
    Arena -->|"multicast delta() + stateHash"| PressRoom
    Arena -->|"multicast delta() + stateHash"| Seat1
    Arena -->|"multicast delta() + stateHash"| SeatN

    %% PressRoom & Commentary Streams
    Broadcaster -->|"generateCommentary(delta, history, analytics)"| PressRoom
    PressRoom -->|"BroadcastFeed(analytics, commentary, replayFrames)"| Seat1
    PressRoom -->|"BroadcastFeed(analytics, commentary, replayFrames)"| SeatN

    %% Primary & Secondary Seat Market
    FanA -->|"1. Purchase Lease<br/>2. listForSale(askPrice)"| Seat1
    FanB -->|"executeTrade(paymentReceipt)"| Seat1
    Seat1 <-->|"authorizeSecondaryTransfer(royaltyAmount)"| Promoter