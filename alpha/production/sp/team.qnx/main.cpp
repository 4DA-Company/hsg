// sp/main.cpp
#include "config.hpp"
#include "solver.hpp"
#include "system.hpp"

#include <iostream>
#include <string>

using namespace maya;
using namespace hsg;

class SolverServicePoint : public System {
public:
    explicit SolverServicePoint(const SystemConfig& cfg)
        : System(cfg, /*autoConnect=*/false),
          solver_(Side::Home, 42) {
        connect(host(), ssl());
    }

    void onDenied(const json::value& data) override {
        std::cerr << "[SP] denied: " << json::serialize(data) << "\n";
    }

    void onGranted(const json::value& data) override {
        std::cout << "[SP] granted: " << json::serialize(data) << "\n";
        for (const auto& [alias, peerAddr] : peers()) {
            this->notify(this->address(), peerAddr, "solver_online", "{\"status\":\"ready\"}");
        }
    }

    void onResponse(const std::string& id, Packet& packet) override {
        std::cout << "[SP] response [" << id << "]: " << packet.transformer.data << "\n";
    }

    void onRequest(const std::string& id, Packet& packet) override {
        std::cout << "[SP] request [" << id << "] from " << packet.peering.from << "\n";

        if (id == "check") {
            int64_t nowMs = Peering::nowMicros() / 1000;
            std::string reply = "{\"status\":\"ok\",\"time\":" + std::to_string(nowMs) + "}";
            this->response(packet, id, reply);
            return;
        }

        if (id == "suggest_target") {
            auto obj = json::parse(packet.transformer.data).as_object();
            int8_t col = static_cast<int8_t>(obj["col"].as_int64());
            int8_t row = static_cast<int8_t>(obj["row"].as_int64());
            solver_.suggestTarget(Zone{col, row});
            this->response(packet, id, "{\"accepted\":true}");
            return;
        }

        if (id == "solve") {
            FieldState state = parseFieldState(packet.transformer.data);
            SolverMove move = solver_.step(state);
            this->response(packet, id, move.toJson());
            return;
        }
    }

    void onEvent(const std::string& id, Packet& packet) override {
        std::cout << "[SP] event [" << id << "]: " << packet.transformer.data << "\n";

        if (id == "suggest_target") {
            auto obj = json::parse(packet.transformer.data).as_object();
            solver_.suggestTarget(Zone{
                static_cast<int8_t>(obj["col"].as_int64()),
                static_cast<int8_t>(obj["row"].as_int64())
            });
        }
    }

private:
    Solver solver_;

    static FieldState parseFieldState(const std::string& rawJson) {
        FieldState st;
        auto obj = json::parse(rawJson).as_object();

        if (obj.contains("tick")) {
            st.tick = static_cast<uint32_t>(obj["tick"].as_int64());
        }
        if (obj.contains("possession")) {
            std::string pos(obj["possession"].as_string());
            st.possession = (pos == "away") ? Side::Away : Side::Home;
        }
        if (obj.contains("ball")) {
            auto b = obj["ball"].as_object();
            st.ball = Zone{
                static_cast<int8_t>(b["col"].as_int64()),
                static_cast<int8_t>(b["row"].as_int64())
            };
        }
        if (obj.contains("home")) {
            const auto& arr = obj["home"].as_array();
            for (size_t i = 0; i < TEAM_SIZE && i < arr.size(); ++i) {
                auto z = arr[i].as_object();
                st.home[i] = Zone{
                    static_cast<int8_t>(z["col"].as_int64()),
                    static_cast<int8_t>(z["row"].as_int64())
                };
            }
        }
        if (obj.contains("away")) {
            const auto& arr = obj["away"].as_array();
            for (size_t i = 0; i < TEAM_SIZE && i < arr.size(); ++i) {
                auto z = arr[i].as_object();
                st.away[i] = Zone{
                    static_cast<int8_t>(z["col"].as_int64()),
                    static_cast<int8_t>(z["row"].as_int64())
                };
            }
        }
        return st;
    }
};

int main() {
    SolverServicePoint sp(config::system);
    sp.run();
    return 0;
}