package personal.scrollbreak;

public class TimerLeaseTest {
    public static void main(String[] args) {
        Lease active=new Lease(60000,true,"");
        assert active.nextCheckDelay(2000,5000)==3000;
        assert active.nextCheckDelay(7200,5000)==52800;
        assert active.nextCheckDelay(58000,63000)==2000;
    }
}
