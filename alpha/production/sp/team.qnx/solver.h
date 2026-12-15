#ifndef HSG_SOLVER_H
#define HSG_SOLVER_H

#include <stdint.h>
#include <stdbool.h>

#ifdef __cplusplus
extern "C" {
#endif

#define HSG_COLS        4
#define HSG_ROWS        3
#define HSG_TEAM_SIZE   5

typedef enum {
    SIDE_HOME = 0,
    SIDE_AWAY = 1
} Side;

typedef struct {
    int8_t col; /* 0 .. 3 */
    int8_t row; /* 0 .. 2 */
} Zone;

typedef struct {
    uint32_t tick;
    Side     possession;
    Zone     ball;
    Zone     home[HSG_TEAM_SIZE];
    Zone     away[HSG_TEAM_SIZE];
    uint16_t score_home;
    uint16_t score_away;
} FieldState;

typedef struct {
    Zone next_formation[HSG_TEAM_SIZE];
    Zone next_ball;
    bool has_ball_action;
} SolverMove;

/* "Class" Solver */
typedef struct {
    Side     side;
    bool     has_target;
    Zone     target_zone;
    uint32_t rng_state;
} Solver;

/* Constructor & Methods */
void solver_init(Solver *self, Side side, uint32_t seed);
void solver_suggest_target(Solver *self, Zone target);
void solver_clear_target(Solver *self);
SolverMove solver_step(Solver *self, const FieldState *state);

#ifdef __cplusplus
}
#endif

#endif /* HSG_SOLVER_H */