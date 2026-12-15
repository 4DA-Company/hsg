// maya/tdpnet.hpp
#pragma once

#include "helper.hpp"
#include "packet.hpp"

#include <boost/asio.hpp>
#include <boost/asio/ssl.hpp>
#include <boost/beast/core.hpp>
#include <boost/beast/ssl.hpp>
#include <boost/beast/websocket.hpp>
#include <boost/beast/websocket/ssl.hpp>
#include <boost/json.hpp>

#include <cstdint>
#include <memory>
#include <string>

namespace maya {

namespace beast     = boost::beast;
namespace websocket = beast::websocket;
namespace net       = boost::asio;
namespace ssl       = boost::asio::ssl;
namespace json      = boost::json;
using tcp           = boost::asio::ip::tcp;

class TDPnet {
public:
    TDPnet()
        : sslCtx_(ssl::context::tlsv12_client),
          plainWs_(ioc_),
          tlsWs_(ioc_, sslCtx_) {
        sslCtx_.set_verify_mode(ssl::verify_none);
    }

    virtual ~TDPnet() = default;

    void connect(const std::string& wsUrl, const std::string& caPem = "") {
        try {
            useTls_ = (wsUrl.rfind("wss://", 0) == 0);

            std::string hostPort = wsUrl;
            std::string target = "/";
            auto schemePos = hostPort.find("://");
            if (schemePos != std::string::npos) {
                hostPort = hostPort.substr(schemePos + 3);
            }
            auto pathPos = hostPort.find('/');
            if (pathPos != std::string::npos) {
                target = hostPort.substr(pathPos);
                hostPort = hostPort.substr(0, pathPos);
            }
            std::string host = hostPort;
            std::string port = useTls_ ? "443" : "80";
            auto colonPos = hostPort.find(':');
            if (colonPos != std::string::npos) {
                host = hostPort.substr(0, colonPos);
                port = hostPort.substr(colonPos + 1);
            }

            tcp::resolver resolver(ioc_);
            auto const results = resolver.resolve(host, port);

            if (useTls_) {
                if (!caPem.empty()) {
                    sslCtx_.add_certificate_authority(boost::asio::buffer(caPem));
                }
                net::connect(beast::get_lowest_layer(tlsWs_), results);
                SSL_set_tlsext_host_name(tlsWs_.next_layer().native_handle(), host.c_str());
                tlsWs_.next_layer().handshake(ssl::stream_base::client);
                tlsWs_.handshake(host + ":" + port, target);
            } else {
                net::connect(plainWs_.next_layer(), results);
                plainWs_.handshake(host + ":" + port, target);
            }

            connected_ = true;
            onConnected(Peering::nowMicros() / 1000);
            readLoop();
        } catch (const std::exception& e) {
            connected_ = false;
            onError(e.what());
            onConnectionError(e.what());
        }
    }

    void run() { ioc_.run(); }

    void send(const std::string& id, const json::value& data) {
        if (!connected_) {
            onError("Socket is not open.");
            return;
        }
        json::object envelope;
        envelope["id"] = id;
        envelope["data"] = data;
        std::string serialized = json::serialize(envelope);

        if (useTls_) {
            tlsWs_.write(net::buffer(serialized));
        } else {
            plainWs_.write(net::buffer(serialized));
        }
    }

    virtual void onConnected(int64_t timestamp) {}
    virtual void onError(const std::string& err) {}
    virtual void onConnectionError(const std::string& err) {}
    virtual void handleEvent(const std::string& id, const json::value& data) {}

private:
    net::io_context ioc_;
    ssl::context sslCtx_;
    websocket::stream<tcp::socket> plainWs_;
    websocket::stream<beast::ssl_stream<tcp::socket>> tlsWs_;
    beast::flat_buffer buffer_;
    bool useTls_{false};
    bool connected_{false};

    void handleRawMessage() {
        try {
            std::string msg = beast::buffers_to_string(buffer_.data());
            buffer_.consume(buffer_.size());
            auto parsed = json::parse(msg).as_object();
            std::string id = std::string(parsed["id"].as_string());
            handleEvent(id, parsed["data"]);
        } catch (const std::exception& e) {
            onError(e.what());
        }
    }

    void readLoop() {
        auto onRead = [this](beast::error_code ec, std::size_t) {
            if (ec) {
                connected_ = false;
                onConnectionError(ec.message());
                return;
            }
            handleRawMessage();
            readLoop();
        };

        if (useTls_) {
            tlsWs_.async_read(buffer_, onRead);
        } else {
            plainWs_.async_read(buffer_, onRead);
        }
    }
};

class Session : public TDPnet {
public:
    void signin(const json::value& data)     { send("signin", data); }
    void signoff(const json::value& data)    { send("signoff", data); }
    void sendData(const std::string& data)   { send("data", data); }
    void sendSignal(const std::string& data) { send("signal", data); }

    void handleEvent(const std::string& id, const json::value& data) override {
        if (id == "error")        onError(data.is_string() ? std::string(data.as_string()) : json::serialize(data));
        else if (id == "open")    onOpen(data);
        else if (id == "signal")  onSignal(data.is_string() ? std::string(data.as_string()) : json::serialize(data));
        else if (id == "data")    onData(data.is_string() ? std::string(data.as_string()) : json::serialize(data));
        else if (id == "granted") onGranted(data);
        else if (id == "denied")  onDenied(data);
    }

    virtual void onOpen(const json::value& data) {}
    virtual void onGranted(const json::value& data) {}
    virtual void onDenied(const json::value& data) {}
    virtual void onSignal(const std::string& raw) {}
    virtual void onData(const std::string& raw) {}
};

class StandardSession : public Session {
public:
    void onSignal(const std::string& raw) override { dispatchPacket(raw); }
    void onData(const std::string& raw) override   { dispatchPacket(raw); }

    virtual void onRequest(const std::string& id, Packet& packet) {}
    virtual void onResponse(const std::string& id, Packet& packet) {}
    virtual void onEvent(const std::string& id, Packet& packet) {}

    // request(this->address(), to_address, "request id", data)
    void request(const std::string& from, const std::string& to, const std::string& id, const std::string& jsonData) {
        std::string pkt = Packeter::createSignal(from, to, jsonData, "request:" + id);
        sendSignal(pkt);
    }

    // response(packet, "request id", data)
    void response(Packet& packet, const std::string& id, const std::string& jsonData) {
        packet.peering = Peering(packet.peering.to, packet.peering.from, "response:" + id);
        packet.transformer.data = jsonData;
        packet.channel.signal = 0;
        sendData(packet.toString());
    }

    // notify(this->address(), to_address, "event id", data)
    void notify(const std::string& from, const std::string& to, const std::string& id, const std::string& jsonData) {
        std::string pkt = Packeter::createSignal(from, to, jsonData, "event:" + id);
        sendSignal(pkt);
    }

private:
    void dispatchPacket(const std::string& raw) {
        Packet packet = Packet::fromString(raw);
        auto sep = packet.peering.subject.find(':');
        if (sep == std::string::npos) return;

        std::string category = packet.peering.subject.substr(0, sep);
        std::string id       = packet.peering.subject.substr(sep + 1);

        if (category == "request")       onRequest(id, packet);
        else if (category == "response") onResponse(id, packet);
        else if (category == "event")    onEvent(id, packet);
    }
};

} // namespace maya