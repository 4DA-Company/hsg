import { Component } from "./base.js";

export class Welcomeback extends Component{
    render(){
        this.shadowRoot.innerHTML = `
            <div part="panel">Welcomeback</div>
        `
    }
}