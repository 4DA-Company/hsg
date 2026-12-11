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