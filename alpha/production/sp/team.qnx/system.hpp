// system.hpp
#pragma once

#include "config.hpp"
#include "maya/tdpnet.hpp"
#include <map>
#include <string>

namespace maya {

class System : public StandardSession {
public:
    explicit System(const SystemConfig& cfg, bool autoConnect = true)
        : config_(cfg) {
        if (autoConnect) {
            connect(host(), ssl());
        }
    }

    const std::string& ssl() const                        { return config_.ssl; }
    const std::string& host() const                       { return config_.host; }
    const std::string& address() const                    { return config_.credential.address; }
    const std::map<std::string, std::string>& peers() const { return config_.peers; }

    json::object credential() const {
        json::object cred;
        cred["accesskey"] = config_.credential.accesskey;
        cred["address"]   = config_.credential.address;
        cred["password"]  = config_.credential.password;
        cred["context"]   = json::parse(config_.credential.context).as_object();
        return cred;
    }

    void onConnected(int64_t) override {
        signin(credential());
    }

protected:
    SystemConfig config_;
};

} // namespace maya