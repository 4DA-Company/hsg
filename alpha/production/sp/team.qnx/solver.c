#include "solver.h"

static inline int8_t clamp_i8(int8_t v, int8_t lo, int8_t hi) {
    return (v < lo) ? lo : ((v > hi) ? hi : v);
}

static inline int abs_i32(int a) {
    return (a < 0) ? -a : a;
}

static uint32_t xorshift32(uint32_t *state) {
    uint32_t x = *state;
    if (x == 0) x = 0x9E3779B9u;
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    *state = x;
    return x;
}

static int count_at(const Zone list[HSG_TEAM_SIZE], Zone z) {
    int count = 0;
    for (int i = 0; i < HSG_TEAM_SIZE; ++i) {
        if (list[i].col == z.col && list[i].row == z.row) {
            ++count;
        }
    }
    return count;
}

void solver_init(Solver *self, Side side, uint32_t seed) {
    if (!self) return;
    self->side = side;
    self->has_target = false;
    self->target_zone = (Zone){ .col = (side == SIDE_HOME) ? 3 : 0, .row = 1 };
    self->rng_state = seed ? seed : 0xA5A51234u;
}

void solver_suggest_target(Solver *self, Zone target) {
    if (!self) return;
    self->target_zone.col = clamp_i8(target.col, 0, HSG_COLS - 1);
    self->target_zone.row = clamp_i8(target.row, 0, HSG_ROWS - 1);
    self->has_target = true;
}

void solver_clear_target(Solver *self) {
    if (!self) return;
    self->has_target = false;
}

SolverMove solver_step(Solver *self, const FieldState *state) {
    SolverMove move;
    move.has_ball_action = false;
    move.next_ball = state->ball;

    const Zone *my_team  = (self->side == SIDE_HOME) ? state->home : state->away;
    const Zone *opp_team = (self->side == SIDE_HOME) ? state->away : state->home;
    const Zone goal      = { .col = (self->side == SIDE_HOME) ? 3 : 0, .row = 1 };

    /* Determine primary attractor: Playmaker target if set, else ball/goal */
    Zone attractor = self->has_target
        ? self->target_zone
        : ((state->possession == self->side) ? goal : state->ball);

    /* 1. Compute contiguous next positions (L_inf <= 1) for all 5 agents */
    for (int i = 0; i < HSG_TEAM_SIZE; ++i) {
        Zone cur = my_team[i];
        Zone best = cur;
        int best_score = -100000;

        /* Role specialization: index 0 anchors defensive line near own goal */
        Zone local_goal = (i == 0)
            ? (Zone){ .col = (self->side == SIDE_HOME) ? 0 : 3, .row = 1 }
            : attractor;

        for (int8_t dc = -1; dc <= 1; ++dc) {
            for (int8_t dr = -1; dr <= 1; ++dr) {
                int8_t nc = cur.col + dc;
                int8_t nr = cur.row + dr;
                if (nc < 0 || nc >= HSG_COLS || nr < 0 || nr >= HSG_ROWS) {
                    continue;
                }

                Zone cand = { .col = nc, .row = nr };
                int dist = abs_i32(cand.col - local_goal.col) + abs_i32(cand.row - local_goal.row);
                int opp_density = count_at(opp_team, cand);
                int friend_density = count_at(move.next_formation, cand); /* up to i-1 */

                /* Potential function: advance toward attractor, avoid crowding & heavy defense */
                int score = -dist * 20 - opp_density * 8 - friend_density * 10;

                /* Tiny deterministic tie-breaker so agents fan out across rows */
                score += (int)(xorshift32(&self->rng_state) & 0x03u);

                if (score > best_score) {
                    best_score = score;
                    best = cand;
                }
            }
        }
        move.next_formation[i] = best;
    }

    /* 2. If in possession, select optimal pass / shot destination */
    if (state->possession == self->side) {
        move.has_ball_action = true;
        Zone best_pass = move.next_formation[0];
        int best_pass_score = -100000;

        for (int i = 0; i < HSG_TEAM_SIZE; ++i) {
            Zone z = move.next_formation[i];
            int att = count_at(move.next_formation, z);
            int def = count_at(opp_team, z);
            int dist_goal = abs_i32(z.col - goal.col) + abs_i32(z.row - goal.row);

            int p_score = (att - def) * 30 - dist_goal * 18;

            /* Immediate goal shot bonus if uncontested */
            if (z.col == goal.col && z.row == goal.row && att > def) {
                p_score += 200;
            }

            /* Strong bonus for human Playmaker's suggested zone */
            if (self->has_target && z.col == self->target_zone.col && z.row == self->target_zone.row) {
                p_score += 90;
            }

            if (p_score > best_pass_score) {
                best_pass_score = p_score;
                best_pass = z;
            }
        }

        move.next_ball = best_pass;

        /* Consume one-shot playmaker suggestion once executed */
        if (self->has_target) {
            self->has_target = false;
        }
    }

    return move;
}