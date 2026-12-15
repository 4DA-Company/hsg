// config.hpp
#pragma once

#include <map>
#include <string>

namespace maya {

struct Credential {
    std::string accesskey;
    std::string password;
    std::string address;
    std::string context{"{}"};
};

struct SystemConfig {
    std::string host;
    std::string ssl;
    Credential  credential;
    std::map<std::string, std::string> peers;
};

namespace config {

inline const SystemConfig system = {
    /* host */ "ws://ip:port",
    /* ssl  */ "",
    /* credential */ {
        /* accesskey */ "",
        /* password  */ "",
        /* address   */ "",
        /* context   */ "{}"
    },
    /* peers */ {
        // e.g. { "peer", "arena.hsg.maya.4da" }
    }
};

} // namespace config
} // namespace maya